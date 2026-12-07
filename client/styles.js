/**
 * Camp page stylesheet.
 *
 * Every color is a host theme token, so light and dark come for free: the theme
 * package redefines these under `body[data-ds-dark-theme]`. No literal colors
 * appear here except the fully transparent/`none` values that are not colors.
 */

/** Stylesheet text injected once by the page component. */
export const CAMP_CSS = `
.eo-page{display:flex;flex-direction:column;gap:14px;padding:18px 22px 32px;max-width:1180px;margin:0 auto;color:var(--dsw-alias-label-primary);font-size:13.5px;line-height:1.5}
/* In dark mode the native checkbox and the scrollbar boxes otherwise stay light. */
body[data-ds-dark-theme] .eo-page{color-scheme:dark}

.eo-top{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:10px;padding-bottom:12px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.eo-top-l{display:flex;flex-direction:column;gap:3px;min-width:0}
.eo-title{margin:0;font-size:18px;font-weight:650;letter-spacing:-.01em}
.eo-coords{font-size:12px;color:var(--dsw-alias-label-secondary)}
.eo-top-r{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.eo-pill{display:inline-flex;align-items:baseline;gap:5px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:999px;padding:3px 10px;font-size:11.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.eo-pill b{color:var(--dsw-alias-label-primary);font-weight:600;font-variant-numeric:tabular-nums}
.eo-pill.is-archived{color:var(--dsw-alias-label-tertiary)}
.eo-syncpill{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:999px;padding:3px 9px;font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;cursor:pointer;font-family:inherit}
.eo-syncpill:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}
.eo-syncpill.is-ok{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}
.eo-syncpill.is-pending{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
.eo-syncpill.is-err{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.eo-syncpill[disabled]{opacity:.6;cursor:default}

.eo-seg{display:inline-flex;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-layer-1)}
.eo-seg button{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;padding:4px 10px;cursor:pointer;font-family:inherit}
.eo-seg button:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.eo-seg button[aria-pressed="true"]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-selected)}

.eo-grid{display:grid;grid-template-columns:minmax(0,42fr) minmax(0,58fr);gap:14px;align-items:start}
@media (max-width:880px){.eo-grid{grid-template-columns:minmax(0,1fr)}}
.eo-col{display:flex;flex-direction:column;gap:12px;min-width:0}

.eo-card{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-card-fill);border-radius:10px;padding:12px 13px;display:flex;flex-direction:column;gap:9px;min-width:0}
.eo-card.is-done{border-color:var(--dsw-alias-state-success-primary)}
.eo-card-h{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.eo-card-t{font-size:11px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}
.eo-muted{color:var(--dsw-alias-label-secondary)}
.eo-faint{color:var(--dsw-alias-label-tertiary)}
.eo-tiny{font-size:11.5px}
.eo-num{font-variant-numeric:tabular-nums}

.eo-dims{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}
.eo-dim{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);border-radius:8px;padding:7px 8px;display:flex;flex-direction:column;gap:1px;min-width:0}
.eo-dim .k{font-size:10px;letter-spacing:.08em;color:var(--dsw-alias-label-tertiary)}
.eo-dim .v{font-size:18px;font-weight:650;font-variant-numeric:tabular-nums;line-height:1.15}
.eo-dim .n{font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.eo-dim.is-blank .v{font-size:12px;font-weight:500;color:var(--dsw-alias-label-tertiary)}

.eo-baseline{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.eo-mode{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:1px 8px;font-size:11px;color:var(--dsw-alias-label-secondary)}
.eo-mode b{color:var(--dsw-alias-label-primary);font-weight:600}

.eo-btn{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-radius:7px;padding:3px 10px;font-size:11.5px;cursor:pointer;font-family:inherit;white-space:nowrap}
.eo-btn:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}
.eo-btn[disabled]{opacity:.5;cursor:default}
.eo-btn.primary{border-color:var(--dsw-alias-button-primary-fill);background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-inverted)}
.eo-btn.primary:hover{background:var(--dsw-alias-button-primary-hover);border-color:var(--dsw-alias-button-primary-hover)}
.eo-btn.ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary)}

.eo-quick{display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--dsw-alias-border-l1);padding-top:9px}
.eo-quick-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}
.eo-quick-field{display:flex;flex-direction:column;gap:2px;min-width:0}
.eo-quick-field span{font-size:10px;letter-spacing:.06em;color:var(--dsw-alias-label-tertiary)}
.eo-input{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border-radius:6px;padding:3px 6px;font:inherit;font-size:12px;font-variant-numeric:tabular-nums;font-family:inherit;min-width:0}
.eo-input:focus{outline:none;border-color:var(--dsw-alias-border-selected)}
.eo-actions{display:flex;gap:6px;align-items:center;flex-wrap:wrap}

.eo-check{display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px}
.eo-check input{accent-color:var(--dsw-alias-state-success-primary);width:15px;height:15px;cursor:pointer;margin:0}
.eo-done-cond{text-decoration:line-through;opacity:.72}
.eo-done-tag{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--dsw-alias-state-success-primary);background:var(--dsw-alias-state-success-tertiary);border-radius:999px;padding:2px 9px;font-size:11.5px;color:var(--dsw-alias-state-success-primary)}
.eo-lines{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--dsw-alias-label-secondary)}

.eo-chart{width:100%;display:block;height:auto}
.eo-chart .eo-grid-line{stroke:var(--dsw-alias-border-l1)}
.eo-chart .eo-axis-line{stroke:var(--dsw-alias-border-l2)}
.eo-chart .eo-axis-text{fill:var(--dsw-alias-label-tertiary);font-size:10px}
.eo-chart .eo-x-text{fill:var(--dsw-alias-label-tertiary);font-size:10px}
.eo-chart .eo-solid{stroke:var(--dsw-alias-brand-primary);stroke-width:2;fill:none;stroke-linecap:round;stroke-linejoin:round}
.eo-chart .eo-dashed{stroke:var(--dsw-alias-label-tertiary);stroke-width:1.6;fill:none}
.eo-chart .eo-dot{fill:var(--dsw-alias-brand-primary)}
.eo-chart .eo-dot-latest{fill:var(--dsw-alias-state-success-primary)}
.eo-chart .eo-dot-blank{fill:var(--dsw-alias-card-fill);stroke:var(--dsw-alias-label-tertiary);stroke-width:1.3;stroke-dasharray:2 2}
.eo-chart .eo-blank-text{fill:var(--dsw-alias-label-tertiary);font-size:9px}
.eo-chart .eo-hit{fill:transparent;cursor:pointer}
.eo-chart .eo-hit:hover+.eo-dot{fill:var(--dsw-alias-state-warn-primary)}

.eo-readout{min-height:34px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);border-radius:8px;padding:5px 9px;font-size:11.5px;color:var(--dsw-alias-label-secondary);display:flex;flex-wrap:wrap;align-items:center;gap:7px}
.eo-readout b{color:var(--dsw-alias-label-primary);font-weight:600}

.eo-tabs{display:flex;flex-wrap:wrap;gap:5px;border-bottom:1px solid var(--dsw-alias-border-l1);padding-bottom:8px}
.eo-tab{border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);border-radius:7px;padding:4px 10px;font-size:11.5px;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:5px}
.eo-tab:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.eo-tab[aria-selected="true"]{border-color:var(--dsw-alias-border-selected);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}
.eo-badge{min-width:15px;height:15px;padding:0 4px;border-radius:999px;background:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-label-on-color);font-size:9.5px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums}

.eo-list{height:340px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding-right:2px}
@media (max-width:880px){.eo-list{height:auto;max-height:360px}}
.eo-row{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:8px;padding:7px 9px;display:flex;gap:8px;align-items:flex-start;cursor:pointer;text-align:left;font-family:inherit;width:100%;color:inherit;font-size:inherit}
.eo-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.eo-row[aria-pressed="true"]{border-color:var(--dsw-alias-border-selected);background:var(--dsw-alias-bg-layer-2)}
.eo-row-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.eo-row-t{font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.eo-row-m{display:flex;flex-wrap:wrap;gap:6px;font-size:11px;color:var(--dsw-alias-label-secondary)}
.eo-tag{font-size:10px;letter-spacing:.03em;padding:0 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.eo-tag.success{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary);background:var(--dsw-alias-state-success-tertiary)}
.eo-tag.business{color:var(--dsw-alias-state-business-primary);border-color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-state-business-tertiary)}
.eo-tag.warn{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-state-warn-tertiary)}
.eo-tag.neutral{color:var(--dsw-alias-label-tertiary);border-color:var(--dsw-alias-border-l1)}
.eo-rp{font-size:11.5px;white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}
.eo-rp.is-zero{color:var(--dsw-alias-label-tertiary)}

.eo-banner{border:1px solid var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-state-warn-tertiary);border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:5px}
.eo-banner-t{font-size:11.5px;font-weight:600;color:var(--dsw-alias-state-warn-primary);letter-spacing:.03em}
.eo-banner-h{font-size:12.5px;color:var(--dsw-alias-label-primary);font-weight:600}
.eo-banner-e{font-size:11.5px;color:var(--dsw-alias-label-secondary)}

.eo-tree{display:flex;flex-direction:column;gap:5px}
.eo-tree-h{font-size:11px;font-weight:600;letter-spacing:.06em;color:var(--dsw-alias-label-tertiary);text-transform:uppercase;margin-top:4px}
.eo-lvl{font-size:11.5px;white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary)}
.eo-lvl.is-baseline{color:var(--dsw-alias-label-tertiary);font-style:italic}

.eo-form{display:flex;flex-direction:column;gap:7px;border-top:1px solid var(--dsw-alias-border-l1);padding-top:9px}
.eo-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.eo-field{display:flex;flex-direction:column;gap:2px;min-width:0}
.eo-field label{font-size:10px;letter-spacing:.06em;color:var(--dsw-alias-label-tertiary)}
.eo-select{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border-radius:6px;padding:3px 6px;font:inherit;font-size:12px;font-family:inherit;min-width:0}

.eo-inspector{height:148px;overflow-y:auto;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);border-radius:9px;padding:9px 11px;display:flex;flex-direction:column;gap:5px}
.eo-insp-h{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.eo-insp-t{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}
.eo-insp-body{font-size:11.5px;color:var(--dsw-alias-label-secondary);line-height:1.55;margin:0;overflow-wrap:anywhere}
.eo-insp-kv{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:11.5px}
.eo-insp-kv span{color:var(--dsw-alias-label-secondary)}
.eo-insp-kv b{color:var(--dsw-alias-label-primary);font-weight:600}
.eo-evid{margin:0;padding-left:15px;display:flex;flex-direction:column;gap:2px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.eo-empty{border:1px dashed var(--dsw-alias-border-l1);border-radius:8px;padding:12px;color:var(--dsw-alias-label-secondary);font-size:11.5px}

/* ---- conversation-side drawer: built for a 260px-380px column ---- */
.eo-drawer{display:flex;flex-direction:column;gap:8px;padding:10px;font-size:12px;line-height:1.45;color:var(--dsw-alias-label-primary);min-width:0;overflow-x:hidden}
body[data-ds-dark-theme] .eo-drawer{color-scheme:dark}
.eo-drawhead{display:flex;align-items:flex-start;justify-content:space-between;gap:6px;padding-bottom:7px;border-bottom:1px solid var(--dsw-alias-border-l1);min-width:0}
.eo-drawhead-l{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}
.eo-drawhead-r{display:flex;align-items:center;gap:4px;flex-shrink:0}
.eo-drawtitle{font-size:12.5px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.eo-drawsync{font-size:9.5px;letter-spacing:.04em;color:var(--dsw-alias-label-tertiary);white-space:nowrap}
.eo-drawnote{font-size:10.5px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.eo-drawerr{color:var(--dsw-alias-state-error-primary)}
.eo-drawcard{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-card-fill);border-radius:8px;padding:7px 8px;display:flex;flex-direction:column;gap:5px;min-width:0}
.eo-drawcard.is-done{border-color:var(--dsw-alias-state-success-primary)}
.eo-drawcard-h{display:flex;align-items:baseline;justify-content:space-between;gap:5px;min-width:0}
.eo-drawcard-t{font-size:10px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.eo-drawdims{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:3px;min-width:0}
.eo-drawdim{display:flex;flex-direction:column;align-items:center;gap:0;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:5px;padding:3px 1px;min-width:0}
.eo-drawdim-k{font-size:8px;letter-spacing:.04em;color:var(--dsw-alias-label-tertiary)}
.eo-drawdim-v{font-size:13px;font-weight:650;font-variant-numeric:tabular-nums;line-height:1.1}
.eo-drawdim.is-blank .eo-drawdim-v{font-size:11px;font-weight:500;color:var(--dsw-alias-label-tertiary)}
.eo-drawmodes{display:flex;flex-wrap:wrap;gap:4px}
.eo-drawtext{margin:0;font-size:11.5px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.eo-drawrpline{display:flex;align-items:baseline;justify-content:space-between;gap:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary);min-width:0}
.eo-drawrpline b{color:var(--dsw-alias-label-primary);font-weight:600;font-variant-numeric:tabular-nums}
.eo-drawrpline.is-archived{color:var(--dsw-alias-label-tertiary)}
.eo-drawalert{display:flex;flex-direction:column;align-items:flex-start;gap:4px;border:1px solid var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-state-warn-tertiary);border-radius:6px;padding:5px 7px;font-size:11px;color:var(--dsw-alias-state-warn-primary)}
.eo-drawquick{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;min-width:0}
.eo-drawquick-btn{width:100%;min-width:0;justify-content:center;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;padding:5px 4px}

/* ---- conversation-flow tool cards: compact, never the transcript's focus ---- */
.eo-chatcard{max-width:640px;width:100%;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-card-fill);border-radius:10px;overflow:hidden;font-size:12px;line-height:1.45;color:var(--dsw-alias-label-primary)}
body[data-ds-dark-theme] .eo-chatcard{color-scheme:dark}
.eo-chatcard.is-error{border-color:var(--dsw-alias-state-error-primary)}
.eo-chatbody{display:flex;flex-direction:column;gap:7px;padding:9px 11px;min-width:0}
.eo-chatrun{padding:8px 11px;color:var(--dsw-alias-label-secondary);font-size:11.5px}
.eo-chatrow{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.eo-chatrow.end{justify-content:flex-end}
.eo-chathead{font-size:12.5px;font-weight:650;white-space:nowrap}
.eo-chattag{font-size:10px;letter-spacing:.03em;padding:0 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.eo-chattag.success{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary);background:var(--dsw-alias-state-success-tertiary)}
.eo-chattag.business{color:var(--dsw-alias-state-business-primary);border-color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-state-business-tertiary)}
.eo-chattag.warn{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-state-warn-tertiary)}
.eo-chattag.neutral{color:var(--dsw-alias-label-tertiary);border-color:var(--dsw-alias-border-l1)}
.eo-chatpill{font-size:10.5px;padding:1px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);white-space:nowrap;margin-left:auto}
.eo-chatpill.is-ok{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary);background:var(--dsw-alias-state-success-tertiary)}
.eo-chatpill.is-faint{color:var(--dsw-alias-label-tertiary)}
.eo-chatdims{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;min-width:0}
.eo-chatdim{display:flex;flex-direction:column;align-items:center;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:5px;padding:3px 1px;min-width:0}
.eo-chatdim-k{font-size:8px;letter-spacing:.04em;color:var(--dsw-alias-label-tertiary)}
.eo-chatdim-v{font-size:13px;font-weight:650;font-variant-numeric:tabular-nums;line-height:1.1}
.eo-chatdim.is-blank .eo-chatdim-v{font-size:10.5px;font-weight:500;color:var(--dsw-alias-label-tertiary)}
.eo-chatmeta{font-size:10.5px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.eo-chatmeta.inline{white-space:nowrap}
.eo-chatrp{display:flex;flex-wrap:wrap;gap:10px;font-size:10.5px;color:var(--dsw-alias-label-secondary)}
.eo-chatrp b{color:var(--dsw-alias-label-primary);font-weight:600;font-variant-numeric:tabular-nums}
.eo-chatrp .is-faint{color:var(--dsw-alias-label-tertiary)}
.eo-chatnote{font-size:10.5px;color:var(--dsw-alias-label-secondary);border-top:1px dashed var(--dsw-alias-border-l1);padding-top:5px;overflow-wrap:anywhere}
.eo-chatnote.is-ok{color:var(--dsw-alias-state-success-primary);border-top-color:var(--dsw-alias-state-success-primary)}
.eo-chatnote.is-err{color:var(--dsw-alias-state-error-primary);border-top-color:var(--dsw-alias-state-error-primary)}
.eo-chattext{margin:0;font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.eo-chatquote{margin:0;font-size:11.5px;color:var(--dsw-alias-label-primary);border-left:2px solid var(--dsw-alias-border-l2);padding-left:7px;overflow-wrap:anywhere}
.eo-chatfoot{display:flex;flex-direction:column;gap:5px;border-top:1px solid var(--dsw-alias-border-l1);padding-top:6px}
.eo-chatfoot.end{align-items:flex-end;border-top:none;padding-top:0}
.eo-chatfoot.end .eo-chatbtn{align-self:flex-end}
.eo-chatquick{display:flex;flex-direction:column;gap:5px}
.eo-chatquick-row{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;min-width:0}
.eo-chatfield{display:flex;flex-direction:column;gap:1px;min-width:0}
.eo-chatfield span{font-size:9px;letter-spacing:.05em;color:var(--dsw-alias-label-tertiary)}
.eo-chatinput{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border-radius:5px;padding:2px 4px;font:inherit;font-size:11.5px;font-family:inherit;font-variant-numeric:tabular-nums;min-width:0}
.eo-chatinput:focus{outline:none;border-color:var(--dsw-alias-border-selected)}
.eo-chatbtn{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-radius:6px;padding:3px 9px;font-size:11px;cursor:pointer;font-family:inherit;white-space:nowrap;align-self:flex-start}
.eo-chatbtn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.eo-chatbtn.primary{border-color:var(--dsw-alias-button-primary-fill);background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-inverted)}
.eo-chatbtn.primary:hover{background:var(--dsw-alias-button-primary-hover);border-color:var(--dsw-alias-button-primary-hover)}
.eo-chatbtn.ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary)}
.eo-chatbtn[disabled]{opacity:.5;cursor:default}
.eo-chatlayers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;min-width:0}
@media (max-width:560px){.eo-chatlayers{grid-template-columns:minmax(0,1fr)}}
.eo-chatlayer{display:flex;flex-direction:column;gap:3px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:6px;padding:5px 6px;min-width:0}
.eo-chatlayer-t{font-size:9.5px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary)}
.eo-chatlayer-empty{font-size:10.5px;color:var(--dsw-alias-label-tertiary);font-style:italic}
.eo-chatlayer-row{display:flex;align-items:baseline;justify-content:space-between;gap:5px;min-width:0}
.eo-chatlayer-s{font-size:11px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;flex:1;min-width:0}
.eo-chatrpmini{font-size:10px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
.eo-chatrpval{font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.eo-chatrpval.is-ok{color:var(--dsw-alias-state-success-primary)}
.eo-chatrpval.is-faint{color:var(--dsw-alias-label-tertiary)}

/* ---- settings section: the host's own page patterns, host tokens only ---- */
.eo-settings{display:flex;flex-direction:column;gap:12px;padding:4px 2px 24px;max-width:720px;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary)}
body[data-ds-dark-theme] .eo-settings{color-scheme:dark}
.eo-settitle{margin:0;font-size:16px;font-weight:650;letter-spacing:-.01em}
.eo-setnote{margin:0;font-size:11.5px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.eo-setnote.inline{align-self:center}
.eo-setnote.ok{color:var(--dsw-alias-state-success-primary)}
.eo-setnote.err{color:var(--dsw-alias-state-error-primary)}
.eo-setcard{display:flex;flex-direction:column;gap:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-card-fill);border-radius:10px;padding:11px 12px;min-width:0}
.eo-setcard-t{font-size:11.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}
.eo-setrow{display:flex;align-items:baseline;justify-content:space-between;gap:10px;min-width:0;flex-wrap:wrap}
.eo-setk{font-size:11.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.eo-setv{font-size:12px;font-variant-numeric:tabular-nums}
.eo-setcode{font-size:11.5px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:5px;padding:1px 6px;overflow-wrap:anywhere}
.eo-setstats{display:flex;flex-wrap:wrap;gap:10px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.eo-setstats b{color:var(--dsw-alias-label-primary);font-weight:600;font-variant-numeric:tabular-nums}
.eo-setfield{display:flex;flex-direction:column;gap:3px;min-width:0}
.eo-setfield > span{font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.eo-setinput{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border-radius:6px;padding:4px 8px;font:inherit;font-size:12.5px;font-family:inherit;min-width:0}
.eo-setinput:focus{outline:none;border-color:var(--dsw-alias-border-selected)}
.eo-setinput.small{width:64px;flex-shrink:0}
.eo-settoggle{display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px}
.eo-settoggle input{accent-color:var(--dsw-alias-brand-primary);width:15px;height:15px;cursor:pointer;margin:0}
.eo-setactions{display:flex;gap:7px;flex-wrap:wrap}
.eo-setbtn{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-radius:7px;padding:4px 11px;font-size:12px;cursor:pointer;font-family:inherit;white-space:nowrap;align-self:flex-start}
.eo-setbtn:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}
.eo-setbtn.primary{border-color:var(--dsw-alias-button-primary-fill);background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-inverted)}
.eo-setbtn.primary:hover{background:var(--dsw-alias-button-primary-hover);border-color:var(--dsw-alias-button-primary-hover)}
.eo-setbtn.ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary)}
.eo-setbtn[disabled]{opacity:.5;cursor:default}
.eo-setlist{display:flex;flex-direction:column;gap:8px}
.eo-setreminder{display:flex;flex-direction:column;gap:6px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);border-radius:8px;padding:8px 9px;min-width:0}
.eo-setdays{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.eo-setday{display:inline-flex;align-items:center;gap:3px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);border-radius:999px;padding:1px 7px;font-size:11px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.eo-setday.is-on{border-color:var(--dsw-alias-border-selected);color:var(--dsw-alias-label-primary);font-weight:600}
.eo-setday input{display:none}
.eo-setfill{display:flex;align-items:center;gap:6px;min-width:0}
.eo-setfiles{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:2px;font-size:11px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.eo-setfiles li{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-line}
.eo-setempty{border:1px dashed var(--dsw-alias-border-l1);border-radius:8px;padding:11px;color:var(--dsw-alias-label-secondary);font-size:11.5px}
.eo-setgrid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;min-width:0}
@media (max-width:560px){.eo-setgrid2{grid-template-columns:minmax(0,1fr)}}
.eo-setfoot{display:flex;align-items:center;justify-content:flex-end;gap:10px;flex-wrap:wrap;border-top:1px solid var(--dsw-alias-border-l1);padding-top:10px}
`
