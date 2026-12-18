import type { ReactNode } from 'react';
import { Typography } from 'antd';

const { Title, Text } = Typography;

export interface PageHeaderProps {
  title: string;
  description?: string;
  icon?: ReactNode;
}

/** 全站统一页面标题组件：标题 + 可选图标 + 可选说明 */
export default function PageHeader({ title, description, icon }: PageHeaderProps) {
  return (
    <div style={{ marginBottom: 16 }}>
      <Title
        level={4}
        style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}
      >
        {icon}
        <span>{title}</span>
      </Title>
      {description && (
        <Text type="secondary" style={{ display: 'block', marginTop: 4 }}>
          {description}
        </Text>
      )}
    </div>
  );
}
