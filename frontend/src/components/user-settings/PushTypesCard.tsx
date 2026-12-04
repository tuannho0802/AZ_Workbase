'use client';

import { Alert, Button, Card, Collapse, Space, Switch, Typography, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import type { PushModule } from '@/lib/api/push.api';
import { isKeyOn, isModuleOn, moduleCount, setGroup, setKey, setModule } from '@/lib/push/push-prefs';

interface Props {
    modules: PushModule[];
    disabledKeys: string[];
    onChange: (next: string[]) => void;
}

/**
 * Loại thông báo đẩy theo Module (PLAN_PUSH GĐ 3). Module hiện theo quyền (BE lọc sẵn). Mỗi Module 1 công tắc tổng
 * (mặc định bật), mở ra để bật/tắt từng loại (vd Checklist: thêm / sửa / xoá / tick / bỏ tick).
 * Chỉ đổi bản nháp - lưu bằng nút Lưu chung của tab.
 */
export function PushTypesCard({ modules, disabledKeys, onChange }: Props) {
    const { token } = theme.useToken();
    return (
        <Card size="small" title="Loại thông báo">
            <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 0 }}>
                Chọn thông báo nào được đẩy tới thiết bị. Tắt ở đây không ảnh hưởng chuông thông báo trong Workbase.
            </Typography.Paragraph>
            <Collapse
                size="small"
                items={modules.map((m) => {
                    const on = isModuleOn(disabledKeys, m.key);
                    const { on: count, total } = moduleCount(disabledKeys, m);
                    return {
                        key: m.key,
                        label: (
                            <Space size={8} wrap>
                                <Typography.Text strong style={{ opacity: on ? 1 : 0.6 }}>
                                    {m.label}
                                </Typography.Text>
                                <Tag color={!on || count === 0 ? 'default' : count === total ? 'success' : 'warning'}>
                                    {on ? `${count}/${total} loại` : 'Đang tắt'}
                                </Tag>
                            </Space>
                        ),
                        extra: (
                            <span onClick={(e) => e.stopPropagation()}>
                                <Switch size="small" checked={on} aria-label={`Thông báo ${m.label}`} onChange={(v) => onChange(setModule(disabledKeys, m, v))} />
                            </span>
                        ),
                        children: (
                            <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                                {!on && m.warnOff && <Alert type="warning" showIcon title={m.warnOff} />}
                                {m.groups.map((g) => {
                                    const keys = g.keys.map((k) => k.key);
                                    const allOn = keys.every((k) => isKeyOn(disabledKeys, k));
                                    return (
                                        <div key={g.label}>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                                                <Typography.Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.4 }}>
                                                    {g.label}
                                                </Typography.Text>
                                                {keys.length > 1 && (
                                                    <Button size="small" type="link" disabled={!on} onClick={() => onChange(setGroup(disabledKeys, keys, !allOn))}>
                                                        {allOn ? 'Tắt cả nhóm' : 'Bật cả nhóm'}
                                                    </Button>
                                                )}
                                            </div>
                                            <div
                                                style={{
                                                    display: 'grid',
                                                    gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                                                    gap: '6px 16px',
                                                }}
                                            >
                                                {g.keys.map((k) => (
                                                    <label
                                                        key={k.key}
                                                        style={{
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: 8,
                                                            cursor: on ? 'pointer' : 'not-allowed',
                                                            color: on ? token.colorText : token.colorTextDisabled,
                                                        }}
                                                    >
                                                        <Switch
                                                            size="small"
                                                            disabled={!on}
                                                            checked={on && isKeyOn(disabledKeys, k.key)}
                                                            aria-label={k.label}
                                                            onChange={(v) => onChange(setKey(disabledKeys, k.key, v))}
                                                        />
                                                        {k.label}
                                                    </label>
                                                ))}
                                            </div>
                                        </div>
                                    );
                                })}
                            </Space>
                        ),
                    };
                })}
            />
        </Card>
    );
}
