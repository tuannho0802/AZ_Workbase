'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { App, Input, Modal, theme } from 'antd';
import type { InputRef } from 'antd';
import { SearchOutlined, StarFilled, StarOutlined } from '@ant-design/icons';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { buildPaletteItems, filterPaletteItems } from '@/lib/command-palette';
import { getVisibleNavItems } from '@/lib/nav-config';
import { useSidebarFavorite } from '@/lib/hooks/useSidebarFavorite';
import { MAX_FAVORITES } from '@/lib/user-settings/sidebar';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

const LISTBOX_ID = 'command-palette-listbox';
const optionId = (key: string) => `command-palette-option-${key}`;

/**
 * Command palette Ctrl+K - chỉ liệt kê trang user được phép vào (cùng nguồn
 * `nav-config.tsx` + `can()` với Sidebar, xem `lib/command-palette.ts`).
 * Được nạp bằng `dynamic import` từ `CommandPaletteHost` nên không nằm trong
 * bundle ban đầu của layout.
 */
export default function CommandPalette({ open, onClose }: CommandPaletteProps) {
  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      closable={false}
      // Thân palette bị huỷ khi đóng -> mỗi lần mở lại là state mới (query rỗng, chọn mục đầu).
      destroyOnHidden
      width={560}
      style={{ top: 96 }}
      styles={{ body: { padding: 0 } }}
    >
      <CommandPaletteBody onClose={onClose} />
    </Modal>
  );
}

function CommandPaletteBody({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const role = useAuthStore((s) => s.user?.role);
  const isRootAdmin = useAuthStore((s) => s.user?.isRootAdmin);
  const { can } = useMyPermissions();
  const { token } = theme.useToken();
  const { message } = App.useApp();
  const pathname = usePathname();
  const fav = useSidebarFavorite();
  // Trang hiện tại (mục menu có path dài nhất khớp URL) - để "Ghim trang hiện tại" (GĐ D #7).
  const currentPage = useMemo(
    () =>
      getVisibleNavItems(role, can, isRootAdmin)
        .filter((i) => i.path !== '/' && (pathname === i.path || pathname?.startsWith(i.path + '/')))
        .sort((a, b) => b.path.length - a.path.length)[0],
    [role, can, isRootAdmin, pathname],
  );
  const pinCurrent = async () => {
    if (!currentPage) return;
    try {
      const r = await fav.toggle(currentPage.key);
      if (r === 'full') message.warning(`Đã ghim đủ ${MAX_FAVORITES} trang - bỏ bớt ở Cài đặt > Sidebar`);
      else message.success(r === 'added' ? `Đã ghim "${currentPage.label}" vào Yêu thích` : `Đã bỏ ghim "${currentPage.label}"`);
      onClose();
    } catch {
      message.error('Không lưu được - thử lại sau');
    }
  };

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<InputRef>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const allItems = useMemo(() => buildPaletteItems(role, can, isRootAdmin), [role, can, isRootAdmin]);
  const results = useMemo(() => filterPaletteItems(allItems, query), [allItems, query]);
  const safeIndex = results.length === 0 ? -1 : Math.min(activeIndex, results.length - 1);
  const activeItem = safeIndex >= 0 ? results[safeIndex] : undefined;

  // Focus ô tìm ngay khi palette hiện ra.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Giữ mục đang chọn trong vùng nhìn thấy khi di chuyển bằng phím.
  useEffect(() => {
    if (!activeItem) return;
    const el = listRef.current?.querySelector<HTMLElement>(`#${optionId(activeItem.key)}`);
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [activeItem]);

  const go = (path: string) => {
    onClose();
    router.push(path);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Đang gõ tiếng Việt qua IME: Enter/mũi tên thuộc về bộ gõ, không điều hướng.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length) setActiveIndex((safeIndex + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length) setActiveIndex((safeIndex - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeItem) go(activeItem.path);
    } else if (e.key === '*' && !query && currentPage) {
      // Gõ "*" khi ô tìm đang trống = ghim/bỏ ghim trang hiện tại.
      e.preventDefault();
      void pinCurrent();
    }
    // Esc: antd Modal tự đóng (keyboard mặc định bật).
  };

  return (
    <>
      <div style={{ padding: 12, borderBottom: `1px solid ${token.colorBorderSecondary}` }}>
        <Input
          ref={inputRef}
          autoFocus
          size="large"
          variant="borderless"
          prefix={<SearchOutlined style={{ color: token.colorTextTertiary }} />}
          placeholder="Tìm trang... (không cần gõ dấu)"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          role="combobox"
          aria-expanded
          aria-controls={LISTBOX_ID}
          aria-activedescendant={activeItem ? optionId(activeItem.key) : undefined}
          aria-label="Tìm trang"
          autoComplete="off"
        />
      </div>

      {currentPage && !query && (
        <button
          type="button"
          onClick={() => void pinCurrent()}
          disabled={fav.pending}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            width: 'calc(100% - 16px)',
            margin: '8px 8px 0',
            padding: '8px 12px',
            border: `1px dashed ${token.colorBorder}`,
            borderRadius: token.borderRadius,
            background: 'transparent',
            color: token.colorText,
            cursor: 'pointer',
            textAlign: 'left',
            font: 'inherit',
          }}
        >
          {fav.isFavorite(currentPage.key) ? <StarFilled style={{ color: '#faad14' }} /> : <StarOutlined />}
          <span style={{ flex: 1, minWidth: 0 }}>
            {fav.isFavorite(currentPage.key) ? 'Bỏ ghim' : 'Ghim'} trang hiện tại <b>{currentPage.label}</b>
            {fav.isFavorite(currentPage.key) ? ' khỏi Yêu thích' : ' vào Yêu thích (Sidebar)'}
          </span>
          <kbd style={{ fontSize: 11, color: token.colorTextTertiary }}>*</kbd>
        </button>
      )}

      <div
        ref={listRef}
        id={LISTBOX_ID}
        role="listbox"
        aria-label="Danh sách trang"
        style={{ maxHeight: 360, overflowY: 'auto', padding: 8 }}
      >
        {results.length === 0 ? (
          <div style={{ padding: '24px 12px', textAlign: 'center', color: token.colorTextTertiary }}>
            Không tìm thấy trang phù hợp
          </div>
        ) : (
          results.map((item, index) => {
            const active = index === safeIndex;
            return (
              <div
                key={item.key}
                id={optionId(item.key)}
                role="option"
                aria-selected={active}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => go(item.path)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '8px 12px',
                  borderRadius: token.borderRadius,
                  cursor: 'pointer',
                  background: active ? token.colorPrimaryBg : 'transparent',
                }}
              >
                <span style={{ fontSize: 16, width: 20, textAlign: 'center', color: token.colorTextSecondary }}>
                  {item.icon}
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 500 }}>{item.label}</div>
                  <div
                    style={{
                      fontSize: 12,
                      color: token.colorTextTertiary,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.description}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div
        style={{
          display: 'flex',
          gap: 16,
          padding: '8px 16px',
          fontSize: 12,
          color: token.colorTextTertiary,
          borderTop: `1px solid ${token.colorBorderSecondary}`,
        }}
      >
        <span>↑↓ chọn</span>
        <span>Enter mở</span>
        <span>Esc đóng</span>
      </div>
    </>
  );
}
