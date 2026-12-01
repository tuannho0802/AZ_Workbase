'use client';

import React from 'react';
import { theme, Tooltip, Typography } from 'antd';

const { Text } = Typography;

/** Số ký tự hiển thị mặc định trước khi cắt "…" (khoảng 40-50 chữ, đủ 1 dòng trong bảng). */
export const POST_TITLE_MAX_CHARS = 50;

/**
 * Hashtag: "#" đứng đầu chuỗi hoặc sau khoảng trắng / dấu câu (KHÔNG bắt "#" giữa link như "trang#muc"), theo sau là
 * chữ (kể cả tiếng Việt có dấu / dấu kết hợp), số hoặc "_". Vd "#giavanghomnay", "#vang9999", "#Fed", "#tin_vàng".
 */
const HASHTAG_RE = /(^|[\s([{,.;:!?"'“”‘’])(#[\p{L}\p{M}\p{N}_]+)/gu;

export type TitlePart = { text: string; hashtag: boolean };

/** Tách chuỗi thành các đoạn thường / hashtag (giữ nguyên thứ tự và mọi ký tự). */
export function splitHashtags(text: string): TitlePart[] {
    const parts: TitlePart[] = [];
    let last = 0;
    for (const m of text.matchAll(HASHTAG_RE)) {
        const start = (m.index ?? 0) + m[1].length;
        if (start > last) parts.push({ text: text.slice(last, start), hashtag: false });
        parts.push({ text: m[2], hashtag: true });
        last = start + m[2].length;
    }
    if (last < text.length) parts.push({ text: text.slice(last), hashtag: false });
    return parts;
}

/**
 * Cắt còn tối đa `max` ký tự + "…". Ưu tiên cắt ở khoảng trắng gần nhất (không cắt đôi 1 từ / hashtag) nếu không lùi
 * quá xa; bỏ dấu câu thừa ở cuối. Trả `{ text, truncated }`.
 */
export function truncateTitle(raw: string, max = POST_TITLE_MAX_CHARS): { text: string; truncated: boolean } {
    const text = raw.replace(/\s+/g, ' ').trim();
    const chars = Array.from(text); // đếm theo ký tự thật (emoji, chữ có dấu)
    if (chars.length <= max) return { text, truncated: false };
    let cut = chars.slice(0, max).join('');
    const space = cut.lastIndexOf(' ');
    if (space >= Math.floor(max * 0.6)) cut = cut.slice(0, space);
    return { text: `${cut.replace(/[\s,.;:!?\-–—·]+$/u, '')}…`, truncated: true };
}

function Highlighted({ text, color, background }: { text: string; color: string; background?: string }) {
    return (
        <>
            {splitHashtags(text).map((p, i) =>
                p.hashtag ? (
                    <span
                        key={i}
                        data-hashtag=""
                        style={{ color, fontWeight: 600, ...(background ? { background, borderRadius: 4, padding: '0 3px' } : {}) }}
                    >
                        {p.text}
                    </span>
                ) : (
                    <React.Fragment key={i}>{p.text}</React.Fragment>
                ),
            )}
        </>
    );
}

/**
 * Tiêu đề bài đăng / clip: cắt ~50 ký tự + "…", rê chuột hiện ĐẦY ĐỦ trong tooltip; hashtag được tô màu (cả trong ô
 * lẫn tooltip). `href` có thì tiêu đề là link mở bài đăng.
 */
export function PostTitle({
    text,
    maxChars = POST_TITLE_MAX_CHARS,
    href,
    strong = false,
    fallback = null,
}: {
    text: string | null | undefined;
    maxChars?: number;
    href?: string | null;
    strong?: boolean;
    fallback?: React.ReactNode;
}) {
    const { token } = theme.useToken();
    const full = (text ?? '').replace(/\s+/g, ' ').trim();
    if (!full) return href ? <a href={href} target="_blank" rel="noopener noreferrer">{fallback}</a> : <>{fallback}</>;
    const { text: shown, truncated } = truncateTitle(full, maxChars);

    const body = <Highlighted text={shown} color={token.colorPrimary} background={token.colorPrimaryBg} />;
    const content = href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" style={strong ? { fontWeight: 600 } : undefined}>
            {body}
        </a>
    ) : strong ? (
        <Text strong>{body}</Text>
    ) : (
        <span>{body}</span>
    );
    if (!truncated) return content;
    return (
        <Tooltip
            title={
                <span style={{ whiteSpace: 'pre-wrap' }}>
                    <Highlighted text={full} color="#91caff" />
                </span>
            }
            styles={{ root: { maxWidth: 480 } }}
        >
            {content}
        </Tooltip>
    );
}
