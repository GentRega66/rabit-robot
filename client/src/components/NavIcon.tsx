import type { ReactElement, SVGProps } from 'react';

export type IconName =
  | 'home' | 'groups' | 'memories' | 'inner' | 'config' | 'plugins' | 'logs' | 'kb'
  | 'gauge' | 'key' | 'cpu' | 'eye' | 'eyeOff' | 'persona' | 'mode' | 'globe'
  | 'sliders' | 'refresh' | 'trash' | 'save' | 'search' | 'list' | 'plug'
  | 'plus' | 'pencil' | 'mute' | 'archive' | 'users' | 'sparkles' | 'robot'
  | 'heart' | 'bubble' | 'db' | 'bulb' | 'doc' | 'warning' | 'clock' | 'chart';

/** 樱花粉点缀色，深浅两种底色上都能看清 */
const ACCENT = '#FF6F9C';

const paths: Record<IconName, ReactElement> = {
  // 兔窝小屋：屋顶 + 爱心窗 + 星光
  home: (
    <>
      <path d="M4.2 10.2 12 3.8l7.8 6.4" />
      <path d="M6.2 9.7v8.5a1.6 1.6 0 0 0 1.6 1.6h8.4a1.6 1.6 0 0 0 1.6-1.6V9.7" />
      <path d="M12 16.5c-1.5-1-2.4-1.9-2.4-2.9a1.4 1.4 0 0 1 2.4-.9 1.4 1.4 0 0 1 2.4.9c0 1-.9 1.9-2.4 2.9Z" fill={ACCENT} stroke="none" />
      <path d="m18.6 3.6.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5 1.3-.5z" fill={ACCENT} stroke="none" />
    </>
  ),
  // 双气泡 + 爱心
  groups: (
    <>
      <path d="M3.2 8.6a3.2 3.2 0 0 1 3.2-3.2h5a3.2 3.2 0 0 1 3.2 3.2v3.1a3.2 3.2 0 0 1-2.3 3.1v2.9l-3-2.6H8.4l-3 2.6v-2.9a3.2 3.2 0 0 1-2.2-3.1z" />
      <path d="M13.6 12.4h3.6a3.1 3.1 0 0 1 3.1 3.1v1.2a3.1 3.1 0 0 1-2.2 3v2.4l-2.6-2.3h-1.9a3.1 3.1 0 0 1-3-2.4" opacity=".55" />
      <path d="M9.4 9.6c-1-.7-1.6-1.2-1.6-1.9a.95.95 0 0 1 1.6-.6.95.95 0 0 1 1.6.6c0 .7-.6 1.2-1.6 1.9Z" fill={ACCENT} stroke="none" />
    </>
  ),
  // 思绪云 + 四角星
  memories: (
    <>
      <path d="M7.5 17.5h8.2a3.4 3.4 0 0 0 .5-6.76 4.7 4.7 0 0 0-8.9-1.2A3.5 3.5 0 0 0 7.5 17.5Z" />
      <circle cx="18.4" cy="16.2" r=".75" opacity=".6" />
      <circle cx="20.1" cy="18.6" r=".5" opacity=".4" />
      <path d="m11.6 11.4.85 1.95 1.95.85-1.95.85-.85 1.95-.85-1.95-1.95-.85 1.95-.85z" fill={ACCENT} stroke="none" />
    </>
  ),
  // 打开的书 + 星光
  inner: (
    <>
      <path d="M12 7.6c-1.9-1.3-4.3-1.6-6.6-1.2v10.9c2.3-.4 4.7-.1 6.6 1.2" />
      <path d="M12 7.6c1.9-1.3 4.3-1.6 6.6-1.2v10.9c-2.3-.4-4.7-.1-6.6 1.2" />
      <path d="M12 7.6v10.9" opacity=".45" />
      <path d="m17.4 3.2.45 1.15 1.15.45-1.15.45-.45 1.15-.45-1.15-1.15-.45 1.15-.45z" fill={ACCENT} stroke="none" />
    </>
  ),
  // 圆润齿轮 + 花心
  config: (
    <>
      <circle cx="12" cy="12" r="3.3" />
      <path d="M18 12h2.2M16.24 16.24l1.56 1.56M12 18v2.2M7.76 16.24 6.2 17.8M6 12H3.8M7.76 7.76 6.2 6.2M12 6V3.8M16.24 7.76 17.8 6.2" />
      <circle cx="12" cy="12" r="1.05" fill={ACCENT} stroke="none" />
    </>
  ),
  // 魔法棒 + 星星
  plugins: (
    <>
      <path d="M4.6 19.4 12 12" />
      <path d="M15.6 3.8l.75 1.9 1.9.75-1.9.75-.75 1.9-.75-1.9-1.9-.75 1.9-.75z" fill={ACCENT} stroke="none" />
      <path d="m9.2 4.4.42 1.03 1.03.42-1.03.42-.42 1.03-.42-1.03-1.03-.42 1.03-.42z" fill={ACCENT} stroke="none" opacity=".65" />
      <path d="m19.8 13 .42 1.03 1.03.42-1.03.42-.42 1.03-.42-1.03-1.03-.42 1.03-.42z" fill={ACCENT} stroke="none" opacity=".5" />
      <path d="M14.6 9.8 16.2 8.2" opacity=".5" />
    </>
  ),
  // 卷轴纸条 + 樱花瓣
  logs: (
    <>
      <path d="M6.6 5.6a2 2 0 0 1 2-2h5.6l3.2 3.2v11.2a2 2 0 0 1-2 2H8.6a2 2 0 0 1-2-2z" />
      <path d="M14.2 3.7v3.3h3.2" opacity=".55" />
      <path d="M9.2 11.4h5.6M9.2 14.2h4.2" opacity=".7" />
      <path d="M16 17.4c1-.2 1.6-.9 1.5-1.8-.9 0-1.6.6-1.5 1.8Z" fill={ACCENT} stroke="none" />
    </>
  ),
  // 知识库：三本叠放的书 + 星星
  kb: (
    <>
      <rect x="3.6" y="4.2" width="16.8" height="4.6" rx="1.4" />
      <rect x="4.8" y="10.2" width="14.4" height="4.4" rx="1.4" />
      <path d="M7.6 16.2h8.8v3.8H7.6z" opacity=".55" />
      <path d="M16.4 4.4v4.2" opacity=".45" />
      <circle cx="6.6" cy="12.4" r=".8" fill={ACCENT} stroke="none" />
      <path d="m18.9 18.2.4 1.05 1.05.4-1.05.4-.4 1.05-.4-1.05-1.05-.4 1.05-.4z" fill={ACCENT} stroke="none" opacity=".8" />
    </>
  ),
  // 仪表盘：半圆表盘 + 指针
  gauge: (
    <>
      <path d="M4.4 16.4a7.6 7.6 0 0 1 15.2 0" />
      <path d="M12 16.2 15.4 11" />
      <circle cx="12" cy="16.4" r="1.15" fill={ACCENT} stroke="none" />
      <path d="m19.2 4.6.45 1.15 1.15.45-1.15.45-.45 1.15-.45-1.15-1.15-.45 1.15-.45z" fill={ACCENT} stroke="none" />
    </>
  ),
  // 钥匙：凭据
  key: (
    <>
      <circle cx="8" cy="16" r="2.9" />
      <path d="M10.2 14 18.4 5.8" />
      <path d="m15.6 8.6 2 2M17.8 6.4l2 2" />
      <circle cx="8" cy="16" r=".9" fill={ACCENT} stroke="none" />
    </>
  ),
  // 芯片：模型
  cpu: (
    <>
      <rect x="6.8" y="6.8" width="10.4" height="10.4" rx="2.2" />
      <rect x="10.1" y="10.1" width="3.8" height="3.8" rx="1" fill={ACCENT} stroke="none" />
      <path d="M9.8 4.2v2.4M14.2 4.2v2.4M9.8 17.4v2.4M14.2 17.4v2.4M4.2 9.8h2.4M4.2 14.2h2.4M17.4 9.8h2.4M17.4 14.2h2.4" />
    </>
  ),
  eye: (
    <>
      <path d="M2.6 12S6.2 6.4 12 6.4 21.4 12 21.4 12 17.8 17.6 12 17.6 2.6 12 2.6 12Z" />
      <circle cx="12" cy="12" r="2.6" />
      <circle cx="12" cy="12" r=".9" fill={ACCENT} stroke="none" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M4.6 8.3C3.3 9.7 2.6 12 2.6 12S6.2 17.6 12 17.6c1.6 0 3-.5 4.2-1.2" />
      <path d="M9.3 6.8c.9-.3 1.8-.4 2.7-.4 5.8 0 9.4 5.6 9.4 5.6s-.9 1.4-2.4 2.8" />
      <path d="M9.9 9.9a2.9 2.9 0 0 0 4.1 4.1" />
      <path d="M4 4l16 16" />
    </>
  ),
  // 人格：爱心 + 星光
  persona: (
    <>
      <path d="M12 20c-3.9-2.6-6.3-4.9-6.3-7.6a3.7 3.7 0 0 1 6.3-2.5 3.7 3.7 0 0 1 6.3 2.5c0 2.7-2.4 5-6.3 7.6Z" />
      <path d="m18.6 3.6.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5 1.3-.5z" fill={ACCENT} stroke="none" />
    </>
  ),
  // 开关：运行模式
  mode: (
    <>
      <rect x="3.2" y="8.2" width="17.6" height="7.6" rx="3.8" />
      <circle cx="16.2" cy="12" r="2.5" fill={ACCENT} stroke="none" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M3.8 12h16.4" />
      <path d="M12 3.6c2.4 2.4 3.9 5.3 3.9 8.4s-1.5 6-3.9 8.4c-2.4-2.4-3.9-5.3-3.9-8.4S9.6 6 12 3.6Z" />
      <circle cx="12" cy="12" r=".85" fill={ACCENT} stroke="none" />
    </>
  ),
  // 滑杆：高级设置
  sliders: (
    <>
      <path d="M4 7.4h8.4M17 7.4h3M4 12h3.4M12 12h8M4 16.6h9.4M17.4 16.6h2.6" />
      <circle cx="14.7" cy="7.4" r="1.9" />
      <circle cx="9.2" cy="12" r="1.9" />
      <circle cx="15" cy="16.6" r="1.9" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 12a8 8 0 1 1-2.4-5.7" />
      <path d="M20.2 4v4.2h-4.2" />
      <circle cx="12" cy="12" r=".9" fill={ACCENT} stroke="none" />
    </>
  ),
  trash: (
    <>
      <path d="M4.4 7h15.2" />
      <path d="M9.4 7V5.4a1.2 1.2 0 0 1 1.2-1.2h2.8a1.2 1.2 0 0 1 1.2 1.2V7" />
      <path d="m6.6 7 .8 11.4a2 2 0 0 0 2 1.9h5.2a2 2 0 0 0 2-1.9L17.4 7" />
      <path d="M10.4 10.8v5.6M13.6 10.8v5.6" opacity=".6" />
    </>
  ),
  save: (
    <>
      <path d="M5.4 4h10.4l3.2 3.2v12a1.2 1.2 0 0 1-1.2 1.2H5.4a1.2 1.2 0 0 1-1.2-1.2V5.2A1.2 1.2 0 0 1 5.4 4Z" />
      <path d="M8.4 4v4.6h6V4" opacity=".7" />
      <rect x="8.2" y="13.4" width="7.6" height="6.6" rx="1" />
      <circle cx="15.6" cy="7" r=".8" fill={ACCENT} stroke="none" />
    </>
  ),
  search: (
    <>
      <circle cx="10.6" cy="10.6" r="6.2" />
      <path d="m15.2 15.2 4.6 4.6" />
      <circle cx="10.6" cy="10.6" r="1" fill={ACCENT} stroke="none" />
    </>
  ),
  list: (
    <>
      <path d="M8.4 6.8h11.2M8.4 12h11.2M8.4 17.2h11.2" />
      <circle cx="4.6" cy="6.8" r="1.1" fill={ACCENT} stroke="none" />
      <circle cx="4.6" cy="12" r="1.1" fill={ACCENT} stroke="none" opacity=".75" />
      <circle cx="4.6" cy="17.2" r="1.1" fill={ACCENT} stroke="none" opacity=".5" />
    </>
  ),
  plug: (
    <>
      <path d="M9 3.2v3.6M15 3.2v3.6" />
      <path d="M6.4 6.8h11.2v3.1a5.6 5.6 0 0 1-11.2 0V6.8Z" />
      <path d="M12 15.5v5.3" />
      <path d="M9.6 20.8h4.8" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5v14M5 12h14" />
      <circle cx="12" cy="12" r="1" fill={ACCENT} stroke="none" />
    </>
  ),
  pencil: (
    <>
      <path d="M4 20l1-4.1L16.1 4.8l3.1 3.1L8.1 19 4 20Z" />
      <path d="m14.4 6.5 3.1 3.1" opacity=".6" />
      <circle cx="19.4" cy="19.4" r=".9" fill={ACCENT} stroke="none" />
    </>
  ),
  mute: (
    <>
      <path d="M3.8 9.8v4.4h3l4.2 3.6V6.2L6.8 9.8h-3Z" />
      <path d="m14.8 9.6 4.4 4.8M19.2 9.6l-4.4 4.8" />
    </>
  ),
  archive: (
    <>
      <path d="M3.8 8.4h16.4v10.4a1.2 1.2 0 0 1-1.2 1.2H5a1.2 1.2 0 0 1-1.2-1.2V8.4Z" />
      <path d="M3 4.4h18v4H3z" />
      <path d="M9.8 12.4h4.4" opacity=".6" />
    </>
  ),
  users: (
    <>
      <circle cx="9.2" cy="8.8" r="3.1" />
      <path d="M3.4 19.4c.5-3.1 2.9-4.8 5.8-4.8s5.3 1.7 5.8 4.8" />
      <circle cx="17.2" cy="9.4" r="2.4" opacity=".55" />
      <path d="M16.4 14.8c2.2.2 3.9 1.7 4.4 4.2" opacity=".55" />
      <circle cx="12.4" cy="19" r=".85" fill={ACCENT} stroke="none" />
    </>
  ),
  sparkles: (
    <>
      <path d="m9.4 4.2.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" fill={ACCENT} stroke="none" />
      <path d="m16.6 11.4.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill={ACCENT} stroke="none" opacity=".75" />
      <path d="m7.6 14.6.55 1.4 1.4.55-1.4.55-.55 1.4-.55-1.4-1.4-.55 1.4-.55z" fill={ACCENT} stroke="none" opacity=".5" />
    </>
  ),
  robot: (
    <>
      <rect x="4.2" y="8" width="15.6" height="11.2" rx="3.2" />
      <path d="M12 8V4.8" />
      <circle cx="12" cy="3.9" r="1.1" fill={ACCENT} stroke="none" />
      <circle cx="9.2" cy="13.4" r="1.1" fill={ACCENT} stroke="none" />
      <circle cx="14.8" cy="13.4" r="1.1" fill={ACCENT} stroke="none" />
      <path d="M9.8 16.6h4.4" opacity=".65" />
    </>
  ),
  heart: (
    <>
      <path d="M12 20.2c-4.1-2.7-6.6-5.1-6.6-8a3.9 3.9 0 0 1 6.6-2.6 3.9 3.9 0 0 1 6.6 2.6c0 2.9-2.5 5.3-6.6 8Z" />
      <path d="M9.6 9.6a1.5 1.5 0 0 1 1.2-.7" opacity=".6" />
      <circle cx="17.8" cy="5.4" r=".9" fill={ACCENT} stroke="none" />
    </>
  ),
  bubble: (
    <>
      <path d="M4 6.6h16v9a2.6 2.6 0 0 1-2.6 2.6H10l-4.6 3.2v-3.2h-.8A2.6 2.6 0 0 1 2 15.6v-6.4a2.6 2.6 0 0 1 2-2.6Z" />
      <circle cx="8.6" cy="12.2" r="1" fill={ACCENT} stroke="none" />
      <circle cx="12" cy="12.2" r="1" fill={ACCENT} stroke="none" opacity=".7" />
      <circle cx="15.4" cy="12.2" r="1" fill={ACCENT} stroke="none" opacity=".45" />
    </>
  ),
  db: (
    <>
      <path d="M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Z" />
      <path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6" />
      <path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
      <circle cx="16.4" cy="6" r=".8" fill={ACCENT} stroke="none" />
    </>
  ),
  bulb: (
    <>
      <path d="M12 3.2a6 6 0 0 1 3.6 10.8c-.6.5-1 1.3-1 2.1H9.4c0-.8-.4-1.6-1-2.1A6 6 0 0 1 12 3.2Z" />
      <path d="M9.6 18.6h4.8M10.4 21h3.2" />
      <path d="M12 8.2v3.4" opacity=".6" />
    </>
  ),
  doc: (
    <>
      <path d="M6.2 3.6h7.6l4.2 4.2v12.6a1.2 1.2 0 0 1-1.2 1.2H6.2A1.2 1.2 0 0 1 5 20.4V4.8a1.2 1.2 0 0 1 1.2-1.2Z" />
      <path d="M13.4 3.8v4.4h4.4" opacity=".6" />
      <path d="M8.6 12.4h6.6M8.6 15.4h4.6" opacity=".7" />
      <circle cx="16.6" cy="19" r=".8" fill={ACCENT} stroke="none" />
    </>
  ),
  warning: (
    <>
      <path d="M12 3.9 20.8 19H3.2L12 3.9Z" />
      <path d="M12 9.2v4.4" />
      <circle cx="12" cy="16.4" r=".95" fill={ACCENT} stroke="none" />
    </>
  ),
  // 柱状图：Token 用量
  chart: (
    <>
      <path d="M4.2 20V11.4M9.4 20V4.6M14.6 20v-6.2M19.8 20V7.8" />
      <path d="M3 20.2h18" opacity=".45" />
      <circle cx="9.4" cy="4.6" r=".9" fill={ACCENT} stroke="none" />
    </>
  ),
  // 闹钟：表盘 + 指针 + 顶部按钮
  clock: (
    <>
      <circle cx="12" cy="13" r="7.2" />
      <path d="M12 9.2V13l2.6 1.7" />
      <path d="M5.6 4.2 3.4 6.4M18.4 4.2l2.2 2.2" opacity=".7" />
      <circle cx="12" cy="13" r="1" fill={ACCENT} stroke="none" />
    </>
  ),
};

/** 统一图标出口：默认继承 currentColor，尺寸 24px */
export function Icon({ name, size = 24, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {paths[name]}
    </svg>
  );
}

/** 兼容旧命名 */
export const NavIcon = Icon;
export type NavIconName = IconName;
