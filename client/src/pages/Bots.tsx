import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  App,
  Badge,
  Button,
  Card,
  Checkbox,
  Col,
  Empty,
  Form,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd';
import {
  CheckCircleOutlined,
  DeleteOutlined,
  ExportOutlined,
  HomeOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  RobotOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import {
  BOT_SYNC_OPTIONS,
  createBot,
  deleteBot,
  fetchBots,
  startBot,
  stopBot,
  type BotInfo,
  type BotSyncKey,
  type BotsResponse,
} from '../api';
import PageHeader from '../components/PageHeader';

const { Title, Text, Paragraph } = Typography;

function urlOf(port: number): string {
  return `${location.protocol}//${location.hostname}:${port}/`;
}

export default function Bots() {
  const { message, modal } = App.useApp();
  const [data, setData] = useState<BotsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const r = await fetchBots();
      setData(r);
      setError('');
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (bot: BotInfo) => {
    setBusy(bot.id);
    try {
      if (bot.running) await stopBot(bot.id);
      else await startBot(bot.id);
      await load(false);
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      setError(msg);
      message.error(msg);
    } finally {
      setBusy('');
    }
  };

  const remove = async (bot: BotInfo) => {
    setBusy(bot.id);
    try {
      await deleteBot(bot.id);
      message.success('已删除机器人');
      await load(false);
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      setError(msg);
      message.error(msg);
    } finally {
      setBusy('');
    }
  };

  const confirmRemove = (bot: BotInfo) => {
    modal.confirm({
      title: `删除「${bot.name}」？`,
      content: '会停止这个机器人的进程，并删除它的配置与数据目录。此操作不可撤销。',
      okText: '确认删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => remove(bot),
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title="机器人管理"
          description="启动、停止、创建与删除机器人"
          icon={<RobotOutlined style={{ color: '#6E62B8' }} />}
        />
        <Space wrap>
          <Button icon={<SyncOutlined />} loading={loading && !!data} onClick={() => void load()} title="刷新">
            刷新
          </Button>
          {data?.canManage && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              新增机器人
            </Button>
          )}
        </Space>
      </div>

      {error && (
        <Alert
          type="error"
          showIcon
          message={`加载失败：${error}`}
          style={{ wordBreak: 'break-all' }}
        />
      )}

      {loading && !data && (
        <Card style={{ textAlign: 'center', padding: '32px 0' }}>
          <Space direction="vertical" size={12}>
            <Spin />
            <Text type="secondary">加载中…</Text>
          </Space>
        </Card>
      )}

      <Row gutter={[16, 16]}>
        {data?.bots.map((b) => (
          <Col key={b.id} xs={24} lg={12}>
            <Card hoverable style={{ height: '100%' }}>
              <Space size={6} wrap>
                <Title level={5} style={{ margin: 0 }}>
                  {b.name}
                </Title>
                {b.isPrimary && <Tag color="gold">主机器人</Tag>}
                {b.self && !b.isPrimary && <Tag color="blue">当前</Tag>}
                <Badge status={b.running ? 'processing' : 'default'} text={b.running ? '运行中' : '已停止'} />
              </Space>
              <Text
                type="secondary"
                style={{ display: 'block', fontSize: 12, marginTop: 4, wordBreak: 'break-all' }}
              >
                {b.id} · 端口 {b.port} · AppID {b.appIdMasked || '未配置'}
              </Text>

              <Space wrap style={{ marginTop: 16 }}>
                <Button
                  type="primary"
                  icon={<HomeOutlined />}
                  disabled={!b.running}
                  onClick={() => window.open(urlOf(b.port), '_blank', 'noopener')}
                >
                  打开管理界面
                </Button>
                {data?.canManage && !b.isPrimary && (
                  <>
                    <Button
                      loading={busy === b.id}
                      icon={b.running ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                      onClick={() => void toggle(b)}
                    >
                      {busy === b.id ? '处理中…' : b.running ? '停止' : '启动'}
                    </Button>
                    <Button
                      danger
                      icon={<DeleteOutlined />}
                      disabled={busy === b.id}
                      onClick={() => confirmRemove(b)}
                    >
                      删除
                    </Button>
                  </>
                )}
              </Space>
            </Card>
          </Col>
        ))}
      </Row>

      {data && data.bots.length <= 1 && (
        <Card>
          <Empty
            image={<RobotOutlined style={{ fontSize: 40, color: '#6E62B8' }} />}
            description={
              <div style={{ maxWidth: 520, margin: '0 auto' }}>
                <Text strong>目前只有主机器人</Text>
                <Paragraph type="secondary" style={{ fontSize: 12, marginTop: 4, marginBottom: 0 }}>
                  {data.canManage
                    ? '点击右上角「新增机器人」，为第二个 QQ 机器人创建独立的管理界面。两个机器人的 AppID 和 AppSecret 不能相同。'
                    : '请回到主机器人的控制台创建新的机器人。'}
                </Paragraph>
              </div>
            }
          />
        </Card>
      )}

      {createOpen && data && (
        <CreateBotModal
          bots={data.bots}
          onClose={() => setCreateOpen(false)}
          onCreated={async () => {
            setCreateOpen(false);
            await load(false);
          }}
        />
      )}
    </div>
  );
}

interface CreateBotFormValues {
  name: string;
  appId: string;
  appSecret: string;
  sourceBotId: string;
  sync: BotSyncKey[];
}

function CreateBotModal({
  bots,
  onClose,
  onCreated,
}: {
  bots: BotInfo[];
  onClose: () => void;
  onCreated: () => void | Promise<void>;
}) {
  const [form] = Form.useForm<CreateBotFormValues>();
  const defaultSourceBotId = bots.find((b) => b.isPrimary)?.id ?? '';
  const watchedSourceBotId = Form.useWatch('sourceBotId', form);
  const sourceBotId = watchedSourceBotId ?? defaultSourceBotId;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ name: string; url: string } | null>(null);

  const submit = async (values: CreateBotFormValues) => {
    setError('');
    setSubmitting(true);
    try {
      const r = await createBot({
        name: values.name.trim(),
        appId: values.appId.trim(),
        appSecret: values.appSecret.trim(),
        sourceBotId: values.sourceBotId || '',
        sync: values.sourceBotId ? values.sync ?? [] : [],
      });
      if (!r.ok || !r.bot) {
        setError(r.error ?? '创建失败');
        return;
      }
      setCreated({ name: r.bot.name, url: `${location.protocol}//${location.hostname}:${r.bot.port}/` });
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      centered
      width={640}
      title={created ? undefined : '新增机器人'}
      closable={!created}
      maskClosable={!submitting}
      destroyOnHidden
      onCancel={onClose}
      footer={
        created ? null : (
          <Space>
            <Button onClick={onClose} disabled={submitting}>
              取消
            </Button>
            <Button type="primary" loading={submitting} onClick={() => form.submit()}>
              创建并启动
            </Button>
          </Space>
        )
      }
    >
      {created ? (
        <div style={{ textAlign: 'center', padding: '12px 0' }}>
          <RobotOutlined style={{ fontSize: 44, color: '#6E62B8', marginBottom: 12 }} />
          <Title level={5} style={{ marginTop: 0 }}>
            「{created.name}」已创建并启动
          </Title>
          <Paragraph type="secondary" style={{ marginBottom: 20, wordBreak: 'break-all' }}>
            管理地址：{created.url}
          </Paragraph>
          <Space>
            <Button icon={<ExportOutlined />} onClick={() => window.open(created.url, '_blank', 'noopener')}>
              打开管理界面
            </Button>
            <Button type="primary" icon={<CheckCircleOutlined />} onClick={() => void onCreated()}>
              完成
            </Button>
          </Space>
        </div>
      ) : (
        <>
          <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 16 }}>
            AppID 与 AppSecret 必须与现有机器人不同，否则会被拒绝
          </Text>
          <Form<CreateBotFormValues>
            form={form}
            layout="vertical"
            requiredMark={false}
            disabled={submitting}
            initialValues={{
              name: '',
              appId: '',
              appSecret: '',
              sourceBotId: defaultSourceBotId,
              sync: ['providers', 'persona', 'interaction'] as BotSyncKey[],
            }}
            onFinish={(values) => void submit(values)}
          >
            <Row gutter={12}>
              <Col xs={24} md={12}>
                <Form.Item
                  label="机器人名称"
                  name="name"
                  rules={[{ required: true, whitespace: true, message: '请填写机器人名称' }]}
                >
                  <Input placeholder="例如：小号 / 测试机器人" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  label="AppID"
                  name="appId"
                  rules={[{ required: true, whitespace: true, message: '请填写 AppID' }]}
                >
                  <Input placeholder="QQ 开放平台的 AppID" />
                </Form.Item>
              </Col>
              <Col xs={24}>
                <Form.Item
                  label="AppSecret"
                  name="appSecret"
                  rules={[{ required: true, whitespace: true, message: '请填写 AppSecret' }]}
                >
                  <Input.Password placeholder="QQ 开放平台的 AppSecret" />
                </Form.Item>
              </Col>
            </Row>

            <Form.Item label="从现有机器人同步" name="sourceBotId" style={{ marginBottom: 4 }}>
              <Select
                style={{ maxWidth: 280 }}
                options={[
                  { value: '', label: '空白配置（不同步）' },
                  ...bots.map((b) => ({ value: b.id, label: b.name })),
                ]}
              />
            </Form.Item>
            <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 12 }}>
              只同步勾选的内容；AppID / AppSecret / 端口永远使用新机器人自己的。
            </Text>

            <Form.Item name="sync" style={{ marginBottom: 0 }}>
              <Checkbox.Group style={{ width: '100%' }} disabled={!sourceBotId}>
                <Row gutter={[8, 8]}>
                  {BOT_SYNC_OPTIONS.map((o) => (
                    <Col xs={24} sm={12} key={o.key}>
                      <Checkbox value={o.key} style={{ alignItems: 'flex-start', width: '100%' }}>
                        <span style={{ display: 'block', minWidth: 0 }}>
                          <Text strong style={{ display: 'block', fontSize: 13 }}>
                            {o.label}
                          </Text>
                          <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                            {o.desc}
                          </Text>
                        </span>
                      </Checkbox>
                    </Col>
                  ))}
                </Row>
              </Checkbox.Group>
            </Form.Item>
          </Form>

          {error && (
            <Alert
              type="error"
              showIcon
              message={error}
              style={{ marginTop: 12, wordBreak: 'break-all' }}
            />
          )}
        </>
      )}
    </Modal>
  );
}
