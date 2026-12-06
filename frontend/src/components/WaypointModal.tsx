import { useEffect, useState } from 'react';
import { X, MapPin } from 'lucide-react';
import type { Lang } from '../types/api';
import { WAYPOINT_ICONS } from '../data/customIcons';
import { getWaypointIconDataUrl } from '../renderer/IconAtlas';

interface WaypointModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  initialX: number;
  initialZ: number;
  initialLabel: string;
  onSave: (wp: { label: string; x: number; z: number; icon: string; color: string }) => void;
}

const PIN_COLORS = [
  '#fbbf24',
  '#34d399',
  '#38bdf8',
  '#a78bfa',
  '#fb7185',
  '#fb923c',
  '#e879f9',
  '#f8fafc',
];

export function WaypointModal({
  open,
  onClose,
  lang,
  initialX,
  initialZ,
  initialLabel,
  onSave,
}: WaypointModalProps) {
  const zh = lang === 'zh';
  const [label, setLabel] = useState(initialLabel);
  const [x, setX] = useState(initialX);
  const [z, setZ] = useState(initialZ);
  const [icon, setIcon] = useState(WAYPOINT_ICONS[0]?.id ?? 'home');
  const [color, setColor] = useState(WAYPOINT_ICONS[0]?.defaultColor ?? '#fbbf24');

  useEffect(() => {
    if (open) {
      setLabel(initialLabel);
      setX(initialX);
      setZ(initialZ);
    }
  }, [open, initialX, initialZ, initialLabel]);

  if (!open) return null;

  const submit = () => {
    onSave({
      label: label.trim() || `(${x}, ${z})`,
      x,
      z,
      icon,
      color,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card glass-strong"
        style={{ width: 'min(420px, calc(100vw - 32px))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <MapPin size={17} color={color} />
            <h3 style={{ fontSize: 14.5, fontWeight: 700 }}>
              {zh ? '添加自定义图标标点' : 'Create Custom Icon Waypoint'}
            </h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {zh ? '标点名称' : 'Label'}
            <input
              className="field-input"
              style={{ marginTop: 4 }}
              value={label}
              autoFocus
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
              }}
              placeholder={zh ? '如：主基地、双刷怪笼、苍白花园入口...' : 'e.g. Main Base, Portal...'}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              X
              <input
                type="number"
                className="field-input mono"
                style={{ marginTop: 4 }}
                value={x}
                onChange={(e) => setX(Number(e.target.value) || 0)}
              />
            </label>
            <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Z
              <input
                type="number"
                className="field-input mono"
                style={{ marginTop: 4 }}
                value={z}
                onChange={(e) => setZ(Number(e.target.value) || 0)}
              />
            </label>
          </div>

          <div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>
              {zh ? '选择标点图标' : 'Choose Icon'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
              {WAYPOINT_ICONS.map((ic) => {
                const active = icon === ic.id;
                return (
                  <button
                    key={ic.id}
                    type="button"
                    className={`mode-card ${active ? 'active' : ''}`}
                    style={{
                      alignItems: 'center',
                      padding: '8px 4px',
                      borderColor: active ? color : undefined,
                      background: active ? `${color}22` : undefined,
                    }}
                    onClick={() => {
                      setIcon(ic.id);
                      setColor(ic.defaultColor);
                    }}
                  >
                    <img
                      src={getWaypointIconDataUrl(ic.id, active ? color : ic.defaultColor)}
                      alt={ic.en}
                      width={20}
                      height={20}
                    />
                    <span style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {zh ? ic.zh : ic.en}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>
              {zh ? '徽章主题色' : 'Accent Color'}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {PIN_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 99,
                    background: c,
                    border: color === c ? '2.5px solid #ffffff' : '1px solid rgba(255,255,255,0.2)',
                    boxShadow: color === c ? `0 0 12px ${c}` : 'none',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn-ghost" onClick={onClose}>
            {zh ? '取消' : 'Cancel'}
          </button>
          <button type="button" className="btn-primary" style={{ height: 32 }} onClick={submit}>
            {zh ? '放置标点' : 'Place Waypoint'}
          </button>
        </div>
      </div>
    </div>
  );
}
