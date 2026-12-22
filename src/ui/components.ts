export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const paths: Record<string,string> = {
  grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  code:'<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18"/>',
  test:'<path d="M9 3h6m-5 0v6L4.5 19a1.4 1.4 0 0 0 1.3 2h12.4a1.4 1.4 0 0 0 1.3-2L14 9V3m-7 13h10"/>',
  image:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 5-5 3 3 4-5 5 7"/>',
  chart:'<path d="M3 20h18M6 17v-5m6 5V7m6 10V3"/>',
  issue:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/>',
  report:'<path d="M6 3h9l5 5v13H6zM15 3v6h5M9 13h8m-8 4h8"/>',
  settings:'<path d="m9 3-.5 3-2 1-2.8-1-2 3.5 2.4 2v2l-2.4 2 2 3.5 2.8-1 2 1 .5 3h4l.5-3 2-1 2.8 1 2-3.5-2.4-2v-2l2.4-2-2-3.5-2.8 1-2-1-.5-3z"/><circle cx="11" cy="12" r="3"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', chevron:'<path d="m7 10 5 5 5-5"/>', arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
  branch:'<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="6" r="2"/><path d="M6 7v10m12-9c0 5-7 5-12 5"/>',
  folder:'<path d="M3 7V5h7l2 3h9v11H3z"/>', upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  download:'<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
  moon:'<path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11z"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  play:'<path d="m8 4 12 8-12 8z"/>', check:'<path d="m4 12 5 5L20 6"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>', refresh:'<path d="M20 8a8 8 0 0 0-14-2L3 9m0-5v5h5m-4 7a8 8 0 0 0 14 2l3-3m0 5v-5h-5"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
  shield:'<path d="M12 3 4 6v6c0 5 4 8 8 10 4-2 8-5 8-10V6z"/><path d="m8 12 3 3 5-6"/>',
  sliders:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="17" r="2" fill="currentColor"/>',
  file:'<path d="M6 3h9l5 5v13H6zM15 3v6h5"/>', copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H4v13h4"/>',
  up:'<path d="m6 15 6-6 6 6"/>', down:'<path d="m6 9 6 6 6-6"/>', trash:'<path d="M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7"/>',
};
export function icon(name: string, size=18) {
  return '<svg class="ico" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] ?? paths.file) + '</svg>';
}
export const mark = '<svg class="mark" viewBox="0 0 36 36" fill="none" aria-hidden="true"><rect width="36" height="36" rx="9" fill="#F26B46"/><path d="M13 9H9v18h4m10-18h4v18h-4M12 19h4l2-6 3 10 2-4h2" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const button = (label: string, action: string, ico?: string, cls='secondary', attrs='') =>
  '<button type="button" class="btn ' + cls + '" data-action="' + esc(action) + '" ' + attrs + '>' + (ico ? icon(ico,16) : '') + esc(label) + '</button>';
export const pill = (text: string, cls='neutral') => '<span class="pill ' + esc(cls) + '">' + esc(text) + '</span>';
export const empty = (title: string, text: string, action='') => '<div class="empty"><div class="empty-icon">' + icon('folder',23) + '</div><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' + action + '</div>';
export const heading = (title: string, description: string, actions='') => '<div class="page-heading"><div><h1>' + esc(title) + '</h1><p>' + esc(description) + '</p></div><div class="heading-actions">' + actions + '</div></div>';
export const number = (n: number | null | undefined, digits=1) => n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('ko-KR',{maximumFractionDigits:digits});
export const date = (s: string) => {const d=new Date(s); return Number.isNaN(d.valueOf()) ? '—' : d.toLocaleString('ko-KR',{dateStyle:'short',timeStyle:'short'});};
export function select(name: string, value: string, options: [string,string][], extra='') {
  return '<select name="' + esc(name) + '" ' + extra + '>' + options.map(([v,l]) => '<option value="' + esc(v) + '"' + (v===value ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
}
export const field = (label: string, control: string, hint='') => '<label class="field"><span>' + esc(label) + '</span>' + control + (hint ? '<small>' + esc(hint) + '</small>' : '') + '</label>';
export const input = (name: string, value='', extra='') => '<input name="' + esc(name) + '" value="' + esc(value) + '" ' + extra + '>';
