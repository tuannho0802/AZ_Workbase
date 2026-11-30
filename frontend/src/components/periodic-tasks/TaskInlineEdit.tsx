'use client';

import React, { useRef, useState } from 'react';
import { DatePicker, Input, Select, TimePicker, theme } from 'antd';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import type { PeriodicTaskStatus } from '@/lib/api/periodic-task-statuses.api';
import { resolveEntityColor } from '@/lib/utils/entityColor';

/**
 * Các ô SỬA NHANH cho bảng "Xem theo Ngày" (`PeriodicTaskSheetTable`) - sửa ngay tại ô thay vì mở Modal Sửa.
 * Mỗi ô: `editable=false` -> chỉ hiển thị (không quyền / Task đang khoá); `editable=true` -> bấm để sửa.
 * `onSave` trả `true` = đã lưu (ô đóng), `false` = lỗi/huỷ (ô GIỮ chế độ sửa để người dùng thử lại - thông báo lỗi do hook lưu hiện).
 */

/** Giá trị vừa lưu được giữ hiển thị tới khi dữ liệu từ server (sau refetch) đổi theo, tránh nháy giá trị cũ. */
function useSavedValue<T>(value: T) {
    const [saved, setSaved] = useState<{ from: T; to: T } | null>(null);
    const shown = saved && saved.from === value ? saved.to : value;
    return [shown, (to: T) => setSaved({ from: value, to })] as const;
}

const HTTP_URL = /^https?:\/\/[^\s]+$/i;
/** Cùng luật với BE (`create-periodic-task.dto.ts`) - chỉ để báo lỗi sớm, BE vẫn validate lại. */
export function validateProductLink(v: string): string | null {
    if (!v) return null;
    if (v.length > 1000) return 'Link tối đa 1000 ký tự';
    return HTTP_URL.test(v) ? null : 'Link phải bắt đầu bằng http:// hoặc https:// và không chứa khoảng trắng';
}

interface InlineTextCellProps {
    value: string | null | undefined;
    editable: boolean;
    onSave: (next: string) => Promise<boolean>;
    label: string;
    placeholder: string;
    multiline?: boolean;
    required?: boolean;
    maxLength?: number;
    validate?: (v: string) => string | null;
    renderView?: (v: string) => React.ReactNode;
}

export function InlineTextCell({ value, editable, onSave, label, placeholder, multiline = false, required = false, maxLength, validate, renderView }: InlineTextCellProps) {
    const { token } = theme.useToken();
    const [shown, setShown] = useSavedValue(value ?? '');
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [hovered, setHovered] = useState(false);
    const busy = useRef(false);
    const skipBlur = useRef(false);

    const view = (v: string) => (renderView ? renderView(v) : v);

    if (!editable) return shown ? <>{view(shown)}</> : null;

    const start = () => {
        skipBlur.current = false;
        setDraft(shown);
        setError(null);
        setEditing(true);
    };
    const cancel = () => {
        setEditing(false);
        setError(null);
    };
    const commit = async (fromBlur: boolean) => {
        if (busy.current) return;
        const next = draft.trim();
        if (next === shown.trim()) return cancel();
        const invalid = required && !next ? 'Không được để trống' : validate?.(next) ?? null;
        if (invalid) {
            // Rời ô khi đang sai -> bỏ thay đổi; còn nhấn Enter -> ở lại ô và báo lỗi.
            if (fromBlur) return cancel();
            setError(invalid);
            return;
        }
        busy.current = true;
        setSaving(true);
        const ok = await onSave(next);
        busy.current = false;
        setSaving(false);
        if (ok) {
            setShown(next);
            setEditing(false);
        }
    };

    if (!editing) {
        return (
            <div
                role="button"
                tabIndex={0}
                aria-label={`Sửa ${label}`}
                title="Bấm để sửa"
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                onClick={(e) => {
                    if ((e.target as HTMLElement).closest('a')) return; // bấm link = mở link, không vào chế độ sửa
                    start();
                }}
                onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        start();
                    }
                }}
                style={{
                    cursor: 'text',
                    minHeight: 22,
                    padding: '1px 4px',
                    margin: '0 -4px',
                    borderRadius: token.borderRadiusSM,
                    border: `1px dashed ${hovered ? token.colorBorder : 'transparent'}`,
                    background: hovered ? token.colorFillQuaternary : undefined,
                }}
            >
                {shown ? view(shown) : <span style={{ color: token.colorTextQuaternary, fontStyle: 'italic' }}>{placeholder}</span>}
            </div>
        );
    }

    const common = {
        autoFocus: true,
        value: draft,
        maxLength,
        disabled: saving,
        status: error ? ('error' as const) : undefined,
        'aria-label': label,
        onBlur: () => {
            if (skipBlur.current) {
                skipBlur.current = false;
                return;
            }
            void commit(true);
        },
    };
    return (
        <div>
            {multiline ? (
                <Input.TextArea
                    {...common}
                    autoSize={{ minRows: 1, maxRows: 8 }}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                            skipBlur.current = true;
                            cancel();
                        } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            void commit(false);
                        }
                    }}
                />
            ) : (
                <Input
                    {...common}
                    onChange={(e) => setDraft(e.target.value)}
                    onPressEnter={() => void commit(false)}
                    onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                            skipBlur.current = true;
                            cancel();
                        }
                    }}
                />
            )}
            {error ? (
                <div style={{ color: token.colorError, fontSize: 12 }}>{error}</div>
            ) : (
                <div style={{ color: token.colorTextQuaternary, fontSize: 11 }}>{multiline ? 'Enter: lưu · Shift+Enter: xuống dòng · Esc: huỷ' : 'Enter: lưu · Esc: huỷ'}</div>
            )}
        </div>
    );
}

interface InlineStatusSelectProps {
    current: { id: number; name: string; color: string };
    statuses: PeriodicTaskStatus[];
    editable: boolean;
    onSave: (statusId: number) => Promise<boolean>;
}

/** Ô TIẾN ĐỘ: Select đổi trạng thái nhanh (có Guard checklist ở hook lưu). */
export function InlineStatusSelect({ current, statuses, editable, onSave }: InlineStatusSelectProps) {
    const [shownId, setShownId] = useSavedValue(current.id);
    const [saving, setSaving] = useState(false);

    if (!editable) return <>{current.name ?? '—'}</>;

    const list = [...statuses].sort((a, b) => a.sortOrder - b.sortOrder);
    const options = (list.some((s) => s.id === current.id) ? list : [...list, { id: current.id, name: current.name, color: current.color }]).map((s) => ({
        value: s.id,
        label: (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: resolveEntityColor(s.color), flex: 'none' }} />
                {s.name}
            </span>
        ),
    }));

    return (
        <Select
            size="small"
            aria-label="Đổi tiến độ công việc"
            style={{ width: '100%', minWidth: 120, textAlign: 'left', textTransform: 'none' }}
            popupMatchSelectWidth={false}
            value={shownId}
            options={options}
            loading={saving}
            disabled={saving}
            onChange={async (id: number) => {
                if (id === shownId) return;
                setSaving(true);
                const ok = await onSave(id);
                setSaving(false);
                if (ok) setShownId(id);
            }}
        />
    );
}

const toDateKey = (v: string) => dayjs(v).format('YYYY-MM-DD');

interface InlineDateCellProps {
    value: string;
    editable: boolean;
    onSave: (next: string) => Promise<boolean>;
    label: string;
    disabledDate?: (d: Dayjs) => boolean;
}

/** Chọn ngày (YYYY-MM-DD) - dùng cho Ngày thực hiện và ngày Deadline. */
export function InlineDateCell({ value, editable, onSave, label, disabledDate }: InlineDateCellProps) {
    const [shown, setShown] = useSavedValue(toDateKey(value));
    const [saving, setSaving] = useState(false);

    if (!editable) return <div>{dayjs(shown).format('DD/MM/YYYY')}</div>;
    return (
        <DatePicker
            size="small"
            allowClear={false}
            format="DD/MM/YYYY"
            aria-label={label}
            style={{ width: 118 }}
            value={dayjs(shown)}
            disabled={saving}
            disabledDate={disabledDate}
            onChange={async (d) => {
                if (!d) return;
                const next = d.format('YYYY-MM-DD');
                if (next === shown) return;
                setSaving(true);
                const ok = await onSave(next);
                setSaving(false);
                if (ok) setShown(next);
            }}
        />
    );
}

interface InlineTimeCellProps {
    value: string; // 'HH:mm'
    editable: boolean;
    onSave: (next: string) => Promise<boolean>;
    label: string;
    /** Hiển thị khi không sửa được (giữ nguyên Tag đỏ cũ). */
    renderView: (v: string) => React.ReactNode;
}

/** Chọn giờ Deadline (HH:mm). */
export function InlineTimeCell({ value, editable, onSave, label, renderView }: InlineTimeCellProps) {
    const [shown, setShown] = useSavedValue(value);
    const [saving, setSaving] = useState(false);

    if (!editable) return <>{renderView(shown)}</>;
    return (
        <TimePicker
            size="small"
            allowClear={false}
            showNow={false}
            format="HH:mm"
            aria-label={label}
            style={{ width: 84 }}
            value={dayjs(`2000-01-01T${shown}`)}
            disabled={saving}
            onChange={async (d) => {
                if (!d) return;
                const next = d.format('HH:mm');
                if (next === shown) return;
                setSaving(true);
                const ok = await onSave(next);
                setSaving(false);
                if (ok) setShown(next);
            }}
        />
    );
}
