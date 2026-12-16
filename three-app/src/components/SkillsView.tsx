import { useState } from 'react';
import { Check, Cpu, Sparkles, Trash2 } from 'lucide-react';
import type { DesktopSkill, SkillKind } from '../types';
import { useI18n } from '../lib/i18n';

interface Props {
  embedded?: boolean;
  skills: DesktopSkill[];
  activeSkillId: string | null;
  onSelectActive(id: string | null): void;
  onRefresh(): Promise<void>;
  searchQuery?: string;
}

export function SkillsView({ embedded = false, skills, activeSkillId, onSelectActive, onRefresh, searchQuery = '' }: Props) {
  const { t, tr } = useI18n();
  const [notice, setNotice] = useState('');

  const kindLabels: Record<SkillKind, string> = {
    prompt: t('提示词技能', 'Prompt Skill'),
    workflow: t('工作流技能', 'Workflow Skill'),
    local_bridge: t('本地软件桥接', 'Local Bridge'),
  };

  const filtered = skills.filter((s) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return s.name.toLowerCase().includes(q)
      || tr(s.name).toLowerCase().includes(q)
      || s.description.toLowerCase().includes(q)
      || tr(s.description).toLowerCase().includes(q)
      || s.tags.some((tag) => tag.toLowerCase().includes(q) || tr(tag).toLowerCase().includes(q));
  });

  function flash(msg: string) {
    setNotice(msg);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? '' : prev)), 3000);
  }

  async function deleteSkill(skill: DesktopSkill) {
    if (skill.builtin) return;
    const displayName = tr(skill.name);
    if (!window.confirm(t(`确认删除技能「${displayName}」？`, `Delete skill "${displayName}"?`))) return;
    const res = await fetch(`/api/desktop/skills/${encodeURIComponent(skill.id)}`, { method: 'DELETE' });
    if (res.ok) {
      if (activeSkillId === skill.id) onSelectActive(null);
      await onRefresh();
      flash(t('已删除技能。', 'Skill deleted.'));
    }
  }

  return (
    <div className={embedded ? '' : 'mx-auto max-w-6xl px-10 py-10 text-zinc-100'}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-zinc-400">
          {t(
            '技能包仅限在 3SI 软件内直接使用，在 3SI Agent 中输入 ',
            'Skills run natively inside 3SI Studio — type ',
          )}
          <code className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-100">@</code>
          {t(' 即可一键调用', ' in 3SI Agent to invoke them')}
        </p>
      </div>

      {notice && <p className="mb-5 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-3 text-sm text-zinc-100">{notice}</p>}

      <div className="grid grid-cols-2 gap-5">
        {filtered.map((skill) => {
          const isActive = skill.id === activeSkillId;
          return (
            <article key={skill.id} className={`flex flex-col rounded-xl border p-5 transition ${isActive ? 'border-white/40 bg-white/[0.06]' : 'border-white/[0.08] bg-[var(--desktop-card)] hover:border-white/[0.18]'}`}>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {skill.kind === 'local_bridge' ? <Cpu size={16} className="text-zinc-300" /> : <Sparkles size={16} className="text-zinc-300" />}
                  <h3 className="text-[15px] font-semibold text-white">{tr(skill.name)}</h3>
                </div>
                <span className="rounded-md border border-white/10 px-2.5 py-0.5 text-xs text-zinc-400">{kindLabels[skill.kind]}</span>
              </div>
              {skill.description && (
                <p className="rounded-lg bg-black/35 px-3.5 py-3 text-[13px] leading-6 text-zinc-300 whitespace-pre-wrap break-words">
                  {tr(skill.description)}
                </p>
              )}
              {skill.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {skill.tags.map((tag) => (
                    <span key={tag} className="rounded-md bg-white/[0.05] px-2 py-0.5 text-xs text-zinc-400">#{tr(tag)}</span>
                  ))}
                </div>
              )}
              <div className="mt-auto flex items-center gap-2 pt-5">
                <button
                  type="button"
                  className={isActive ? 'primary-button !py-1.5' : 'secondary-button !py-1.5'}
                  onClick={() => onSelectActive(isActive ? null : skill.id)}
                >
                  {isActive ? <><Check size={14} /> {t('已在 Agent 启用', 'Pinned in Agent')}</> : t('设为 Agent 常用', 'Pin to Agent')}
                </button>
                {!skill.builtin && (
                  <button type="button" className="secondary-button ml-auto !py-1.5 text-zinc-400 hover:!text-red-300" onClick={() => void deleteSkill(skill)}>
                    <Trash2 size={13} /> {t('删除', 'Delete')}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
