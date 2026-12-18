import type { ThemeConfig } from 'antd';
import zhCN from 'antd/locale/zh_CN';

/** 低饱和樱花粉：仅用于心形、在线状态、徽标等情感化点缀，不作大面积底色或主按钮色 */
export const SAKURA_ACCENT = '#EFAFC6';

export const themeConfig: ThemeConfig = {
  token: {
    colorPrimary: '#6E62B8',
    colorInfo: '#6E62B8',
    colorLink: '#6E62B8',
    colorBgLayout: '#F6F7FB',
    colorBgContainer: '#FFFFFF',
    colorTextBase: '#2E3248',
    colorBorder: '#E7E9F2',
    borderRadius: 10,
    controlHeight: 36,
    fontFamily:
      '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", system-ui, sans-serif',
  },
  components: {
    Menu: { itemBorderRadius: 8 },
    Card: { borderRadiusLG: 12 },
  },
};

export { zhCN };

export default themeConfig;
