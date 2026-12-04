'use client';

import { Alert, Card, Checkbox, Radio, Select, Space, Switch, TimePicker, Typography } from 'antd';
import dayjs from 'dayjs';
import type { PushSettings, PushSettingsPatch } from '@/lib/api/push.api';
import { describeQuiet, QUIET_DAY_OPTIONS, sameClock, timezoneOptions } from '@/lib/push/push-prefs';

type QuietView = Pick<
    PushSettings,
    'quietEnabled' | 'quietStart' | 'quietEnd' | 'quietDays' | 'quietAllowManual' | 'timezone' | 'catchupMode' | 'quietUntil'
>;

interface Props {
    value: QuietView;
    /** Múi giờ của thiết bị đang dùng (gợi ý khi khác cài đặt). */
    deviceTimezone?: string;
    onChange: (patch: PushSettingsPatch) => void;
}

const toDayjs = (hhmm: string) => dayjs().hour(Number(hhmm.slice(0, 2))).minute(Number(hhmm.slice(3, 5))).second(0);

/**
 * Giờ yên lặng + gửi bù (PLAN_PUSH GĐ 4). Trong giờ yên lặng không đẩy (thông báo vẫn vào chuông); hết giờ thì gửi
 * bù những thông báo CHƯA ĐỌC theo kiểu đã chọn. Chỉ đổi bản nháp - lưu bằng nút Lưu chung.
 */
export function PushQuietCard({ value: v, deviceTimezone, onChange }: Props) {
    const sameTime = v.quietStart === v.quietEnd;
    return (
        <Card size="small" title="Giờ yên lặng">
            <Space orientation="vertical" size={14} style={{ width: '100%' }}>
                <Space align="start">
                    <Switch checked={v.quietEnabled} aria-label="Bật giờ yên lặng" onChange={(x) => onChange({ quietEnabled: x })} />
                    <div>
                        <Typography.Text strong>Không đẩy thông báo trong khung giờ</Typography.Text>
                        <div>
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                Thông báo vẫn vào chuông như bình thường và được gửi bù khi hết giờ yên lặng.
                            </Typography.Text>
                        </div>
                    </div>
                </Space>

                {v.quietEnabled && v.quietUntil && (
                    <Alert
                        type="info"
                        showIcon
                        title={`Đang trong giờ yên lặng - tạm giữ thông báo đẩy đến ${dayjs(v.quietUntil).format('HH:mm DD/MM')}`}
                    />
                )}

                <div style={{ opacity: v.quietEnabled ? 1 : 0.55 }}>
                    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                        <Space wrap size={[12, 8]} align="center">
                            <Typography.Text>Từ</Typography.Text>
                            <TimePicker
                                format="HH:mm"
                                style={{ width: 110 }}
                                minuteStep={5}
                                allowClear={false}
                                needConfirm={false}
                                disabled={!v.quietEnabled}
                                value={toDayjs(v.quietStart)}
                                onChange={(d) => d && onChange({ quietStart: d.format('HH:mm') })}
                                aria-label="Giờ bắt đầu"
                            />
                            <Typography.Text>đến</Typography.Text>
                            <TimePicker
                                format="HH:mm"
                                style={{ width: 110 }}
                                minuteStep={5}
                                allowClear={false}
                                needConfirm={false}
                                disabled={!v.quietEnabled}
                                value={toDayjs(v.quietEnd)}
                                onChange={(d) => d && onChange({ quietEnd: d.format('HH:mm') })}
                                aria-label="Giờ kết thúc"
                            />
                            {!sameTime && (
                                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                    {describeQuiet(v)}
                                </Typography.Text>
                            )}
                        </Space>
                        {sameTime && v.quietEnabled && <Alert type="error" showIcon title="Giờ bắt đầu và kết thúc phải khác nhau" />}

                        <div>
                            <Typography.Text>Áp dụng các ngày </Typography.Text>
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                (ngày bắt đầu khung giờ; không chọn = mọi ngày)
                            </Typography.Text>
                            <div style={{ marginTop: 6 }}>
                                <Checkbox.Group
                                    disabled={!v.quietEnabled}
                                    options={QUIET_DAY_OPTIONS}
                                    value={v.quietDays}
                                    onChange={(days) => onChange({ quietDays: days as number[] })}
                                />
                            </div>
                        </div>

                        <Space wrap size={[12, 8]} align="center">
                            <Typography.Text>Múi giờ</Typography.Text>
                            <Select
                                style={{ minWidth: 220 }}
                                disabled={!v.quietEnabled}
                                value={v.timezone}
                                options={timezoneOptions(v.timezone, deviceTimezone)}
                                onChange={(tz) => onChange({ timezone: tz })}
                                aria-label="Múi giờ"
                            />
                            {deviceTimezone && !sameClock(deviceTimezone, v.timezone) && (
                                <Typography.Link disabled={!v.quietEnabled} onClick={() => onChange({ timezone: deviceTimezone })}>
                                    Dùng múi giờ của thiết bị này ({deviceTimezone})
                                </Typography.Link>
                            )}
                        </Space>

                        <Space align="start">
                            <Switch
                                size="small"
                                disabled={!v.quietEnabled}
                                checked={v.quietAllowManual}
                                aria-label="Vẫn đẩy thông báo từ quản lý"
                                onChange={(x) => onChange({ quietAllowManual: x })}
                            />
                            <Typography.Text>Vẫn đẩy &quot;Thông báo từ quản lý&quot; trong giờ yên lặng</Typography.Text>
                        </Space>

                        <div>
                            <Typography.Text strong>Gửi bù khi hết giờ yên lặng</Typography.Text>
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {' '}
                                (chỉ thông báo bạn chưa đọc)
                            </Typography.Text>
                            <div style={{ marginTop: 6 }}>
                                <Radio.Group
                                    disabled={!v.quietEnabled}
                                    value={v.catchupMode}
                                    onChange={(e) => onChange({ catchupMode: e.target.value as PushSettings['catchupMode'] })}
                                    options={[
                                        { value: 'summary', label: '1 thông báo tóm tắt' },
                                        { value: 'each', label: 'Từng thông báo (tối đa 10)' },
                                        { value: 'off', label: 'Không gửi bù' },
                                    ]}
                                />
                            </div>
                        </div>
                    </Space>
                </div>
            </Space>
        </Card>
    );
}
