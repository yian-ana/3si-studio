import React, { useMemo, useState } from 'react';
import { Copy, Check, QrCode, Smartphone, X } from 'lucide-react';
import { generateQrSvgDataUrl } from '../lib/qrSvg';

export interface MobileCameraStatus {
  running: boolean;
  port: number | null;
  token: string;
  connected: boolean;
  recordedCount: number;
  ips: Array<{ name: string; address: string }>;
  url: string;
}

interface MobileCameraModalProps {
  status: MobileCameraStatus | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}

export const MobileCameraModal: React.FC<MobileCameraModalProps> = ({
  status,
  loading,
  error,
  onClose,
}) => {
  const [selectedIp, setSelectedIp] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [qrExpanded, setQrExpanded] = useState(true);

  const activeIp = useMemo(() => {
    if (!status?.ips?.length) return '';
    if (selectedIp && status.ips.some((item) => item.address === selectedIp)) return selectedIp;
    return status.ips[0].address;
  }, [selectedIp, status?.ips]);

  const activeUrl = useMemo(() => {
    if (!status?.running || !status.port || !status.token || !activeIp) return '';
    return `http://${activeIp}:${status.port}/?token=${status.token}`;
  }, [activeIp, status?.port, status?.running, status?.token]);

  const qrSrc = useMemo(() => {
    if (!activeUrl) return '';
    try {
      return generateQrSvgDataUrl(activeUrl);
    } catch {
      return '';
    }
  }, [activeUrl]);

  const copyUrl = async () => {
    if (!activeUrl) return;
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const showQr = !status?.connected || qrExpanded;

  return (
    <div
      className="workbench-float absolute right-3 top-3 z-50 w-72 overflow-hidden rounded-xl border shadow-2xl"
      style={{
        background: 'var(--desktop-panel, #131316)',
        borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.14))',
        color: 'var(--desktop-text, #fafafa)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-3.5 py-2.5"
        style={{ borderColor: 'var(--desktop-border, rgba(255, 255, 255, 0.08))' }}
      >
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Smartphone size={14} />
          <span>手机虚拟摄像机</span>
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: status?.connected ? '#22c55e' : '#eab308' }}
            title={status?.connected ? '手机已连接' : '等待扫码连接'}
          />
        </div>
        <div className="flex items-center gap-1">
          {status?.connected && (
            <button
              type="button"
              className="icon-button-small"
              title={showQr ? '收起二维码' : '显示二维码'}
              onClick={() => setQrExpanded((v) => !v)}
            >
              <QrCode size={13} />
            </button>
          )}
          <button
            type="button"
            className="icon-button-small"
            title="停止服务并关闭"
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="p-3.5 text-xs">
        {loading ? (
          <div className="py-6 text-center" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
            正在启动局域网摄像机服务…
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-red-400">
            {error}
          </div>
        ) : (
          <>
            <div className="mb-2.5 flex items-center justify-between text-[11px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
              <span>{status?.connected ? '手机已连接 · 实时操控中' : '手机与电脑连同一 Wi-Fi 后扫码'}</span>
              <span className="font-semibold" style={{ color: 'var(--desktop-text, #fafafa)' }}>
                已录 {status?.recordedCount ?? 0} 机位
              </span>
            </div>

            {showQr && qrSrc && (
              <div className="mb-2.5 flex flex-col items-center gap-2 rounded-lg bg-white p-3">
                <img src={qrSrc} alt="手机虚拟摄像机二维码" className="h-40 w-40" />
              </div>
            )}

            {status?.ips && status.ips.length > 1 && showQr && (
              <div className="mb-2">
                <label className="mb-1 block text-[10px]" style={{ color: 'var(--desktop-muted, #8e9099)' }}>
                  如扫不出请切换局域网网卡 IP：
                </label>
                <select
                  value={activeIp}
                  onChange={(e) => setSelectedIp(e.target.value)}
                  className="field-control !h-7 !py-0 text-[11px]"
                >
                  {status.ips.map((item) => (
                    <option key={item.address} value={item.address}>
                      {item.address} ({item.name})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeUrl && showQr && (
              <div className="mb-2.5 flex items-center gap-1.5">
                <input
                  readOnly
                  value={activeUrl}
                  className="field-control !h-7 flex-1 !px-2 text-[10px]"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  type="button"
                  className="secondary-button !h-7 !px-2 text-[10px]"
                  onClick={() => void copyUrl()}
                  title="复制局域网链接"
                >
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                </button>
              </div>
            )}

            <div className="rounded-lg border px-2.5 py-2 text-[10px] leading-relaxed" style={{ borderColor: 'var(--desktop-border, rgba(255,255,255,0.08))', color: 'var(--desktop-muted, #8e9099)' }}>
              左手摇杆走位 · 右手划屏转向 · 点红色快门自动记录为 3SI 相机机位。关闭此浮窗即自动停止局域网服务。
            </div>
          </>
        )}
      </div>
    </div>
  );
};
