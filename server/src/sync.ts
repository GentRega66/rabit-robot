/**
 * 机器人数据 ↔ 私有 Git 仓库 同步
 *
 * 工作目录隔离在 data/sync-workspace/，每次 push/pull 前清空重建，保证提交纯净。
 * 凭证策略：SSH 地址自动找 ~/.ssh/id_ed25519 / id_rsa（显式 -i 指定）；
 *           HTTPS 地址用「账号:Token」内联，账号可留空（依次尝试 oauth2 / token 作账号 / x-access-token）。
 *           Token 存在配置里，自动推送也能用；日志中的凭证一律打码。
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import yaml from 'yaml';
import { DATA_DIR } from './paths.js';
import { logger } from './logger.js';
import type { BotConfig } from './types.js';
import type { NewBotEngine } from './engine.js';
import { saveConfig } from './config.js';

export interface PushOptions {
  remote?: string;
  branch?: string;
  username?: string;
  token?: string;
  includeConfig?: boolean;
  message?: string;
}

export interface SyncResult {
  ok: boolean;
  logs: string[];
  remote: string;
  branch: string;
  commit?: string;
  elapsed: number;
  error?: string;
  /** pull 专用：恢复的内容概览 */
  restored?: {
    persona: boolean;
    knowledgeDocs?: number;
    aliases?: number;
    groups?: number;
    mem0Files?: number;
    mood: boolean;
    stats: boolean;
    reminders?: number;
  };
}

const WORKDIR = path.resolve(DATA_DIR, 'sync-workspace');

export class GitSyncer {
  private _timer: NodeJS.Timeout | null = null;
  private _lastAutoPushRun = 0;

  constructor(private getEngine: () => NewBotEngine, private getConfig: () => BotConfig) {}

  // ==================== 公共接口 ====================

  /** 手动触发一次 push */
  async push(opts: PushOptions = {}): Promise<SyncResult> {
    const cfg = this.getConfig();
    const remote = (opts.remote ?? cfg.sync?.remote ?? '').trim();
    const branch = (opts.branch ?? cfg.sync?.branch ?? 'main').trim();
    const token = (opts.token ?? cfg.sync?.token ?? '').trim() || undefined;
    const username = (opts.username ?? cfg.sync?.username ?? '').trim() || undefined;
    const includeConfig = opts.includeConfig ?? false;
    return this.doPush({ remote, branch, token, username, includeConfig, message: opts.message });
  }

  /** 从远端仓库拉取并恢复到本地磁盘 + 知识库 SQLite */
  async pull(opts: PushOptions = {}): Promise<SyncResult> {
    const cfg = this.getConfig();
    const remote = (opts.remote ?? cfg.sync?.remote ?? '').trim();
    const branch = (opts.branch ?? cfg.sync?.branch ?? 'main').trim();
    const token = (opts.token ?? cfg.sync?.token ?? '').trim() || undefined;
    const username = (opts.username ?? cfg.sync?.username ?? '').trim() || undefined;
    return this.doPull({ remote, branch, token, username });
  }

  /** 启动/重启自动推送定时器。engine 启动成功后 & reloadConfig 时都要调一次。 */
  start(): void {
    this.stop();
    const cfg = this.getConfig();
    const interval = cfg.sync?.pushIntervalMinutes ?? 60;
    const enabled = cfg.sync?.enabled ?? false;
    const autoPush = cfg.sync?.autoPush ?? false;
    const remote = (cfg.sync?.remote ?? '').trim();

    if (!enabled || !autoPush || !remote) {
      logger.info('[sync] 自动推送未启用（需启用 sync 开关 + autoPush + 填好 remote）');
      return;
    }
    const ms = Math.max(5, interval) * 60_000;
    this._timer = setInterval(() => {
      // 上一轮还没跑完就跳过
      const now = Date.now();
      if (now - this._lastAutoPushRun < 10_000) return;
      this._lastAutoPushRun = now;
      this.push({ message: `⚙️ 定时自动同步 ${new Date().toISOString()}` }).then((r) => {
        if (r.ok) logger.info(`[sync] ✅ 自动推送完成（${r.commit ?? 'n/a'}, ${r.elapsed}ms）`);
        else logger.warn(`[sync] ⚠ 自动推送失败：${r.error ?? r.logs.slice(-3).join('\n')}`);
      });
    }, ms);
    // 进程被 kill 前尝试 flush 一次
    const flushOnce = () => {
      process.removeListener('SIGTERM', flushOnce);
      process.removeListener('SIGINT', flushOnce);
      this.push({ message: `🛑 退出前自动同步 ${new Date().toISOString()}` }).catch(() => {});
    };
    process.once('SIGTERM', flushOnce);
    process.once('SIGINT', flushOnce);
    logger.info(`[sync] 自动推送已启用，每 ${interval} 分钟推一次 → ${remote}`);
  }

  stop(): void {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  isAutoPushing(): boolean {
    return this._timer !== null;
  }

  // ==================== push 实现 ====================

  private async doPush(ctx: {
    remote: string; branch: string; token?: string; username?: string; includeConfig: boolean; message?: string;
  }): Promise<SyncResult> {
    const { remote, branch } = ctx;
    const logs: string[] = [];
    const t0 = Date.now();
    const log = (m: string) => {
      const line = `[${new Date().toLocaleTimeString()}] ${m}`;
      logs.push(line);
      logger.info(`[sync] ${m}`);
    };
    const result: SyncResult = { ok: false, logs, remote, branch, elapsed: 0 };

    try {
      if (!remote) throw new Error('未配置 Git 远端地址');
      log(`开始推送 → ${remote} (分支 ${branch})`);

      this.resetWorkdir();
      const wp = WORKDIR;

      // 导出
      this.exportPersona(wp);
      const mode = (this.getConfig().personaMode ?? 'structured');
      log(`✓ persona.json（mode=${mode}）`);
      if (mode === 'emergent' && this.getConfig().emergentPersona) {
        fs.writeFileSync(path.join(wp, 'emergentPersona.json'), JSON.stringify(this.getConfig().emergentPersona, null, 2), 'utf-8');
        fs.writeFileSync(path.join(wp, 'personaMode.json'), JSON.stringify({ mode: 'emergent' }, null, 2), 'utf-8');
        log('✓ emergentPersona.json + personaMode.json');
      } else {
        fs.writeFileSync(path.join(wp, 'personaMode.json'), JSON.stringify({ mode: 'structured' }, null, 2), 'utf-8');
      }
      this.exportKnowledge(wp);
      log('✓ knowledge/');
      this.exportGroups(wp);
      log('✓ groups.json');
      this.exportMem0(wp);
      log('✓ mem0/');
      this.exportMood(wp);
      log('✓ mood.json / stats.json');
      this.exportReminders(wp);
      log('✓ reminders.json');
      if (ctx.includeConfig) { this.exportConfig(wp); log('✓ config.safe.json'); }
      this.writeGitignore(wp);
      this.writeReadme(wp);

      const { git, candidates } = this.prepareGit(wp, remote, branch, ctx.token, ctx.username, log);

      git(['init', '-b', branch]);
      this.ensureGitUser(wp);
      git(['config', 'core.sshCommand', this.buildSshCmd(remote)]);

      git(['add', '-A']);
      const hasChanges = git(['status', '--porcelain']).split('\n').some((l) => l.trim());

      if (!hasChanges) {
        log('没有变化，跳过 commit');
      } else {
        const msg = ctx.message ?? `📦 Rabbit Robot 数据同步 ${new Date().toISOString()}`;
        git(['commit', '-m', msg]);
        result.commit = git(['rev-parse', 'HEAD']).slice(0, 7);
        log(`✓ commit ${result.commit}`);
      }

      // push：先尝试 merge 远端历史，再 push；merge 失败则 force-with-lease 兜底。
      // HTTPS 多组凭证（oauth2 / token 作为账号 / x-access-token）逐个尝试。
      this.withAuthFallback(candidates, log, (remoteUrl) => {
        try {
          git(['remote', 'remove', 'origin']);
        } catch { /* 忽略 */ }
        git(['remote', 'add', 'origin', remoteUrl]);

        try {
          git(['fetch', 'origin', branch]);
          try {
            git(['merge', `origin/${branch}`, '--allow-unrelated-histories', '-X', 'ours', '-m', 'merge remote']);
            log('✓ 已合并远端历史');
          } catch {
            try { git(['reset', '--hard', 'HEAD']); } catch { /* 忽略 */ }
            try { git(['merge', '--abort']); } catch { /* 忽略 */ }
            log('⚠ merge 冲突，改用 force-with-lease');
          }
        } catch (e: any) {
          const msg = String(e?.message ?? e);
          // 认证类错误要往上抛，交给 fallback 换凭证；其他（空仓库）忽略
          if (/Authentication failed|could not read Username|terminal prompts disabled|HTTP 40[13]|Invalid username or password|Invalid credentials|Permission denied/i.test(msg)) {
            throw e;
          }
          log(`远端 fetch/merge 跳过（空仓库）: ${msg.slice(-150)}`);
        }

        try {
          git(['push', '-u', 'origin', branch]);
        } catch {
          git(['push', '-u', '--force-with-lease', 'origin', branch]);
        }
      });
      log(`✓ 已推送到 origin/${branch}`);

      result.ok = true;
      result.elapsed = Date.now() - t0;
      log(`✅ 推送完成（${result.elapsed}ms）`);
      this.markResult('ok', remote, branch, 'push 成功');
    } catch (e: any) {
      result.ok = false;
      result.elapsed = Date.now() - t0;
      const errMsg = e?.message ?? String(e);
      result.error = errMsg;
      logs.push(`[ERR] ${errMsg}`);
      logger.error(`[sync] push 失败: ${errMsg}`);
      this.markResult('fail', remote, branch, errMsg.slice(0, 300));
    }
    return result;
  }

  // ==================== pull 实现 ====================

  private async doPull(ctx: { remote: string; branch: string; token?: string; username?: string }): Promise<SyncResult> {
    const { remote, branch } = ctx;
    const logs: string[] = [];
    const t0 = Date.now();
    const log = (m: string) => {
      const line = `[${new Date().toLocaleTimeString()}] ${m}`;
      logs.push(line);
      logger.info(`[sync] ${m}`);
    };
    const result: SyncResult = { ok: false, logs, remote, branch, elapsed: 0, restored: { persona: false, knowledgeDocs: 0, aliases: 0, groups: 0, mem0Files: 0, mood: false, stats: false } };

    try {
      if (!remote) throw new Error('未配置 Git 远端地址');
      log(`开始拉取 ← ${remote} (分支 ${branch})`);

      this.resetWorkdir();
      const wp = WORKDIR;
      const { git, candidates } = this.prepareGit(wp, remote, branch, ctx.token, ctx.username, log);

      git(['init', '-b', branch]);
      this.ensureGitUser(wp);
      git(['config', 'core.sshCommand', this.buildSshCmd(remote)]);
      this.withAuthFallback(candidates, log, (remoteUrl) => {
        try {
          git(['remote', 'remove', 'origin']);
        } catch { /* 忽略 */ }
        git(['remote', 'add', 'origin', remoteUrl]);
        git(['fetch', 'origin', branch]);
      });
      git(['reset', '--hard', `origin/${branch}`]);
      log('✓ 工作目录已重置为远端最新');

      // 恢复
      const restored = result.restored!;

      // 先读 personaMode.json（pull 里保存的），决定怎么恢复
      const modeFile = path.join(wp, 'personaMode.json');
      const savedMode: 'structured' | 'emergent' = fs.existsSync(modeFile)
        ? (JSON.parse(fs.readFileSync(modeFile, 'utf-8')).mode ?? 'structured')
        : 'structured';

      if (savedMode === 'emergent' && fs.existsSync(path.join(wp, 'emergentPersona.json'))) {
        const ep = JSON.parse(fs.readFileSync(path.join(wp, 'emergentPersona.json'), 'utf-8'));
        this.restoreEmergentPersonaToConfig(ep);
        log('✓ emergentPersona.json + personaMode=emergent → 已写回 config.local.yaml');
        restored.persona = true; // 复用 persona 标志位
      } else if (fs.existsSync(path.join(wp, 'persona.json'))) {
        this.restorePersonaToConfig(path.join(wp, 'persona.json'));
        log(`✓ persona.json + personaMode=structured → 已写回 config.local.yaml`);
        restored.persona = true;
      }

      const docsPath = path.join(wp, 'knowledge', 'docs.json');
      const aliasesPath = path.join(wp, 'knowledge', 'aliases.json');
      if (fs.existsSync(docsPath)) {
        const docsData = JSON.parse(fs.readFileSync(docsPath, 'utf-8'));
        const aliasesData = fs.existsSync(aliasesPath) ? JSON.parse(fs.readFileSync(aliasesPath, 'utf-8')) : null;
        await (this.getEngine() as any).knowledge.importDocs({
          docs: docsData.docs,
          aliases: aliasesData?.aliases ?? undefined,
        });
        restored.knowledgeDocs = docsData.count ?? docsData.docs?.length ?? 0;
        restored.aliases = Object.keys(aliasesData?.aliases ?? {}).length;
        log(`✓ 知识库已恢复（${restored.knowledgeDocs} 篇 + ${restored.aliases} 个别名）`);
      }

      const groupsPath = path.join(wp, 'groups.json');
      if (fs.existsSync(groupsPath)) {
        const gd = JSON.parse(fs.readFileSync(groupsPath, 'utf-8'));
        // 仓库里存的是导出包装 { exportedAt, count, groups:[...] }；
        // 本地 groups.json 必须是扁平的 { guildId: profile } —— 不能直接拷，否则 metadata 会变成脏群
        const list: any[] = Array.isArray(gd) ? gd : Array.isArray(gd?.groups) ? gd.groups : Object.values(gd ?? {});
        const flat: Record<string, any> = {};
        for (const g of list) {
          if (g && typeof g === 'object' && typeof g.guildId === 'string' && g.guildId) flat[g.guildId] = g;
        }
        fs.writeFileSync(path.resolve(DATA_DIR, 'groups.json'), JSON.stringify(flat, null, 2), 'utf-8');
        restored.groups = Object.keys(flat).length;
        log(`✓ groups.json → data/groups.json（${restored.groups} 个群）`);
      }

      const mem0Dst = path.resolve(DATA_DIR, 'mem0');
      const mem0Src = path.join(wp, 'mem0');
      if (fs.existsSync(mem0Src)) {
        fs.rmSync(mem0Dst, { recursive: true, force: true });
        fs.cpSync(mem0Src, mem0Dst, { recursive: true });
        const files = fs.readdirSync(mem0Dst).length;
        restored.mem0Files = files;
        log(`✓ mem0/ 已恢复（${files} 个文件）`);
      }

      for (const f of ['mood.json', 'stats.json']) {
        const src = path.join(wp, f);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.resolve(DATA_DIR, f));
          log(`✓ ${f} 已恢复`);
          if (f === 'mood.json') restored.mood = true; else restored.stats = true;
        }
      }

      const remindersSrc = path.join(wp, 'reminders.json');
      if (fs.existsSync(remindersSrc)) {
        const data = JSON.parse(fs.readFileSync(remindersSrc, 'utf-8'));
        const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
        fs.writeFileSync(path.resolve(DATA_DIR, 'reminders.json'), JSON.stringify(list, null, 2), 'utf-8');
        restored.reminders = list.length;
        log(`✓ reminders.json 已恢复（${list.length} 条定时提醒）`);
      }

      result.ok = true;
      result.elapsed = Date.now() - t0;
      log(`✅ 拉取完成（${result.elapsed}ms）`);
      log('💡 建议到控制台点「重启」让新数据完全生效');
      this.markResult('ok', remote, branch, 'pull 成功');
    } catch (e: any) {
      result.ok = false;
      result.elapsed = Date.now() - t0;
      const errMsg = e?.message ?? String(e);
      result.error = errMsg;
      logs.push(`[ERR] ${errMsg}`);
      logger.error(`[sync] pull 失败: ${errMsg}`);
      this.markResult('fail', remote, branch, errMsg.slice(0, 300));
    }
    return result;
  }

  // ==================== 私有：git 辅助 ====================

  /** 构造 HTTPS/SSH 通用的 git 子进程 helper；HTTPS 会给出多组凭证候选 */
  private prepareGit(
    wp: string,
    remote: string,
    _branch: string,
    token: string | undefined,
    username: string | undefined,
    log: (m: string) => void,
  ) {
    const gitEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined) gitEnv[k] = v;
    // 禁止 git 交互式索要账号密码（否则在后台会一直挂着）
    gitEnv.GIT_TERMINAL_PROMPT = '0';
    gitEnv.GCM_INTERACTIVE = 'never';

    const isHttps = /^https?:\/\//i.test(remote);
    const candidates: string[] = [];

    if (isHttps) {
      const m = remote.match(/^(https?:\/\/)([^@\/]+@)?([^\/]+)(.*)$/i);
      const clean = m ? `${m[1]}${m[3]}${m[4] ?? ''}` : remote;
      const tk = (token ?? '').trim();
      const user = (username ?? '').trim();
      if (tk && m) {
        // 常见平台都接受「账号:token」；没填账号时按平台习惯依次尝试
        if (user) {
          candidates.push(`${m[1]}${encodeURIComponent(user)}:${encodeURIComponent(tk)}@${m[3]}${m[4] ?? ''}`);
        } else {
          candidates.push(`${m[1]}oauth2:${encodeURIComponent(tk)}@${m[3]}${m[4] ?? ''}`);
          candidates.push(`${m[1]}${encodeURIComponent(tk)}:@${m[3]}${m[4] ?? ''}`);
          candidates.push(`${m[1]}x-access-token:${encodeURIComponent(tk)}@${m[3]}${m[4] ?? ''}`);
        }
        log(`HTTPS 凭证已应用（${user || 'oauth2'} + token）`);
      } else if (tk) {
        log('⚠ 远端地址格式无法内联 token，将匿名访问');
      }
      // 无 token 时也尝试一次（公开仓库 / 系统凭证管理器里已有凭证）
      candidates.push(clean);
    } else {
      const homeKey = path.join(os.homedir(), '.ssh', 'id_ed25519');
      const rsaKey = path.join(os.homedir(), '.ssh', 'id_rsa');
      const keyFile = fs.existsSync(homeKey) ? homeKey : fs.existsSync(rsaKey) ? rsaKey : '';
      if (keyFile) log(`SSH 使用私钥：${keyFile}`);
      else if (!process.env.SSH_AUTH_SOCK) log('⚠ 未找到 SSH 私钥也无 agent');
      candidates.push(remote);
    }

    const mask = (s: string) => {
      let out = s;
      if (token) out = out.split(token).join('***');
      for (const c of candidates) out = out.split(c).join(maskUrl(c));
      return out.replace(/(\/\/)[^@\/\s]+@/g, '$1***@');
    };

    const git = (args: string[]): string => {
      // credential.helper 置空：避免 Windows 凭据弹窗阻塞后台同步
      const full = ['-c', 'credential.helper=', ...args];
      log(`$ ${mask(['git', ...full].join(' '))}`);
      try {
        // execFileSync 直接传 argv，不经过 shell：Windows 的 cmd 不认单引号，避免参数被拆错
        return execFileSync('git', full, {
          cwd: wp,
          encoding: 'utf-8',
          env: gitEnv,
          timeout: 90_000,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        }).trim();
      } catch (e: any) {
        const stderr = mask(e?.stderr ?? e?.message ?? String(e));
        log(`✗ ${stderr}`);
        throw new Error(stderr.slice(-600));
      }
    };

    return { git, candidates };
  }

  /** 依次尝试凭证候选，认证类错误才换下一组 */
  private withAuthFallback<T>(candidates: string[], log: (m: string) => void, fn: (remote: string) => T): T {
    let lastErr: any;
    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      try {
        return fn(cand);
      } catch (e: any) {
        lastErr = e;
        const msg = String(e?.message ?? e);
        const isAuth = /Authentication failed|could not read Username|terminal prompts disabled|HTTP 40[13]|returned error: 40[13]|Invalid username or password|Invalid credentials|Permission denied/i.test(msg);
        if (!isAuth || i === candidates.length - 1) throw e;
        log(`⚠ 认证失败，换用下一组凭证重试（${i + 2}/${candidates.length}）`);
      }
    }
    throw lastErr;
  }

  /** 生成 SSH 命令（含 -i 指向私钥） */
  private buildSshCmd(remote: string): string {
    if (/^https?:\/\//i.test(remote)) return 'ssh -o StrictHostKeyChecking=accept-new';
    const homeKey = path.join(os.homedir(), '.ssh', 'id_ed25519');
    const rsaKey = path.join(os.homedir(), '.ssh', 'id_rsa');
    const keyFile = fs.existsSync(homeKey) ? homeKey : fs.existsSync(rsaKey) ? rsaKey : '';
    // git 会用 sh 执行 core.sshCommand，Windows 路径要转正斜杠再加引号
    return keyFile
      ? `ssh -o StrictHostKeyChecking=accept-new -i "${keyFile.replace(/\\/g, '/')}"`
      : 'ssh -o StrictHostKeyChecking=accept-new';
  }

  /** 保证 git 有 user.name / user.email（从全局读，读不到就用默认） */
  private ensureGitUser(wp: string) {
    const readCfg = (key: string) => {
      try {
        return execFileSync('git', ['config', '--global', key], { encoding: 'utf-8', timeout: 5000, windowsHide: true }).trim();
      } catch {
        return '';
      }
    };
    const email = readCfg('user.email') || 'rabbit@local';
    const name = readCfg('user.name') || 'Rabbit Robot';
    execFileSync('git', ['config', 'user.name', name], { cwd: wp, timeout: 5000, windowsHide: true });
    execFileSync('git', ['config', 'user.email', email], { cwd: wp, timeout: 5000, windowsHide: true });
  }

  /** 回写 lastSyncAt/status/message 到 config（不触发 reloadConfig） */
  private markResult(status: 'ok' | 'fail', remote: string, branch: string, message: string) {
    try {
      const cfg = this.getConfig();
      cfg.sync = {
        ...(cfg.sync ?? { enabled: false, remote: '', branch: 'main', autoPush: false, pushIntervalMinutes: 60, lastSyncAt: 0, lastStatus: 'idle', lastMessage: '' }),
        remote,
        branch,
        lastSyncAt: Date.now(),
        lastStatus: status,
        lastMessage: message.slice(0, 300),
      };
      saveConfig(cfg);
    } catch (e: any) {
      logger.warn(`[sync] 回写状态失败: ${e?.message}`);
    }
  }

  // ==================== 私有：导出 ====================

  private resetWorkdir() {
    fs.rmSync(WORKDIR, { recursive: true, force: true });
    fs.mkdirSync(WORKDIR, { recursive: true });
  }

  private exportPersona(wp: string) {
    fs.writeFileSync(path.join(wp, 'persona.json'), JSON.stringify(this.getConfig().persona, null, 2), 'utf-8');
  }

  private exportKnowledge(wp: string) {
    const kDir = path.join(wp, 'knowledge');
    fs.mkdirSync(kDir, { recursive: true });
    const engine: any = this.getEngine() as any;
    const docs = engine.knowledge.listAllDocs();
    fs.writeFileSync(path.join(kDir, 'docs.json'), JSON.stringify({ exportedAt: Date.now(), count: docs.length, docs }, null, 2), 'utf-8');
    fs.writeFileSync(path.join(kDir, 'aliases.json'), JSON.stringify({ exportedAt: Date.now(), aliases: engine.knowledge.aliases() }, null, 2), 'utf-8');
  }

  private exportGroups(wp: string) {
    const groups = (this.getEngine() as any).groupStore.list ? (this.getEngine() as any).groupStore.list() : [];
    fs.writeFileSync(path.join(wp, 'groups.json'), JSON.stringify({ exportedAt: Date.now(), count: groups.length, groups }, null, 2), 'utf-8');
  }

  private exportMem0(wp: string) {
    const mem0Src = path.resolve(DATA_DIR, 'mem0');
    const mem0Dst = path.join(wp, 'mem0');
    if (fs.existsSync(mem0Src)) fs.cpSync(mem0Src, mem0Dst, { recursive: true });
  }

  private exportMood(wp: string) {
    for (const f of ['mood.json', 'stats.json']) {
      const src = path.resolve(DATA_DIR, f);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(wp, f));
    }
  }

  private exportReminders(wp: string) {
    const e = this.getEngine() as any;
    const items = e.reminders?.list ? e.reminders.list() : [];
    fs.writeFileSync(path.join(wp, 'reminders.json'), JSON.stringify(items, null, 2), 'utf-8');
  }

  private exportConfig(wp: string) {
    const cfg = this.getConfig();
    fs.writeFileSync(path.join(wp, 'config.safe.json'), JSON.stringify({
      exportedAt: Date.now(),
      persona: cfg.persona,
      knowledge: cfg.knowledge,
      mem0: { enabled: cfg.mem0.enabled, topK: cfg.mem0.topK, autoStore: cfg.mem0.autoStore, scope: cfg.mem0.scope },
      vision: cfg.vision,
      reply: cfg.reply,
      proactive: cfg.proactive,
      mood: cfg.mood,
      inner: cfg.inner,
    }, null, 2), 'utf-8');
  }

  private restorePersonaToConfig(personaJsonPath: string) {
    const persona = JSON.parse(fs.readFileSync(personaJsonPath, 'utf-8'));
    // config.local.yaml 位于 server 根目录（process.cwd()），而不是 data/
    const cfgPath = path.resolve(process.cwd(), 'config.local.yaml');
    if (!fs.existsSync(cfgPath)) throw new Error('找不到 config.local.yaml，无法恢复 persona');
    const doc = yaml.parseDocument(fs.readFileSync(cfgPath, 'utf-8'));
    doc.setIn(['persona'], persona);
    fs.writeFileSync(cfgPath, doc.toString(), 'utf-8');
  }

  /** emergent 模式恢复：写回 personaMode + emergentPersona 到 config.local.yaml */
  private restoreEmergentPersonaToConfig(ep: unknown) {
    const cfgPath = path.resolve(process.cwd(), 'config.local.yaml');
    if (!fs.existsSync(cfgPath)) throw new Error('找不到 config.local.yaml，无法恢复 emergentPersona');
    const doc = yaml.parseDocument(fs.readFileSync(cfgPath, 'utf-8'));
    doc.setIn(['personaMode'], 'emergent');
    doc.setIn(['emergentPersona'], ep);
    fs.writeFileSync(cfgPath, doc.toString(), 'utf-8');
  }

  private writeGitignore(wp: string) {
    fs.writeFileSync(path.join(wp, '.gitignore'), REPO_GITIGNORE, 'utf-8');
  }

  private writeReadme(wp: string) {
    const readme = `# 🐰 Rabbit Robot 数据仓库

这是你的 **Rabbit Robot 机器人数据** 私有仓库，由同步功能自动写入。

## 目录

\`\`\`
persona.json          # 机器人人格
knowledge/docs.json   # 知识库全文
knowledge/aliases.json # 黑话/绰号别名
groups.json           # 群聊印象、黑话、成员昵称
mem0/                 # Mem0 记忆数据库（SQLite）
mood.json / stats.json # 情绪 + 运营统计
reminders.json        # 定时提醒任务
\`\`\`

## 恢复到新机器

\`\`\`bash
git clone <仓库 URL>
# 把内容拷回 server/data/：
#   persona.json → 写入 config.local.yaml 的 persona 字段
#   knowledge/docs.json + aliases.json → 调「重启」会从 SQLite 重建
#   groups.json → 取出 groups 数组转成 { guildId: profile } 扁平结构再写入 data/groups.json
#   mem0/ / mood.json / stats.json / reminders.json → 原样拷到 data/
# 然后点控制台的「重启」
\`\`\`

## 同步方式

- **手动**：控制台「配置 → 同步仓库」→ 点「立即同步」或「从 Git 拉取并恢复」。
- **定时自动推送**：开启 autoPush + 填 pushIntervalMinutes，机器人后台定时推。
- **SSH**（推荐）：本机 \`ssh-add ~/.ssh/id_ed25519\`，公钥加到平台。
- **HTTPS + Token**：用 HTTPS 形式仓库 URL，在「同步仓库」里填账号（可选）和 Access Token。

—— 本仓库由 Rabbit Robot 自动维护，请勿手工删改核心文件。
`;
    fs.writeFileSync(path.join(wp, 'README.md'), readme, 'utf-8');
  }
}

const REPO_GITIGNORE = `# 运行时临时文件
*.db-wal
*.db-shm
*.log
.DS_Store
.env
`;

/** 隐藏 URL 里的账号/密码，避免写进日志 */
function maskUrl(u: string): string {
  return u.replace(/^([a-z]+:\/\/)[^@\/]+@/i, '$1***@');
}
