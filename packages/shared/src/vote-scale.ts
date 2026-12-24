const style = `
.vote-scale{--tone:var(--accent);--preview:var(--tone);--at:var(--rest);--fill:var(--reach);--mid:15px;--behind-scale:var(--behind,var(--background,var(--surface)));--quiet:var(--muted-foreground,var(--muted));--idle:var(--edge,color-mix(in srgb,var(--ink) 26%,var(--surface)));--spring:cubic-bezier(.19,.93,.34,1.28);--out:cubic-bezier(.2,.8,.22,1);position:relative;display:flex;min-width:0;max-width:350px;margin-left:calc(7px - min(10cqi,35px));container-type:inline-size;isolation:isolate}
.vote-scale.vetoed{--tone:var(--danger)}
.vote-scale::before,.vote-scale::after{content:"";position:absolute;top:calc(var(--mid) - 1px);left:10%;width:80%;height:2px;border-radius:2px;pointer-events:none}
.vote-scale::before{background:var(--line)}
.vote-scale::after{background:var(--accent);clip-path:inset(0 calc((1 - var(--fill)) * 100%) 0 0);transition:clip-path 190ms var(--out),background-color 140ms,opacity 140ms}
.vote-scale.unvoted::before{background:repeating-linear-gradient(to right,color-mix(in srgb,var(--edge) 88%,transparent) 0 4px,transparent 4px 7px)}
.vote-scale.unvoted::after{background:repeating-linear-gradient(to right,var(--accent) 0 4px,transparent 4px 7px);opacity:.82}
.vote-scale .stop{position:relative;z-index:2;display:flex;flex:1 1 0;flex-direction:column;align-items:center;min-width:0;margin:0;padding:3px 0 4px;border:0;border-radius:9px;background:none;color:var(--quiet);font-family:inherit;font-size:clamp(9.5px,4.1cqi,11px);font-weight:520;line-height:1.3;letter-spacing:normal;white-space:nowrap;outline-offset:-1px;cursor:pointer}
.vote-scale .spot{position:relative;display:flex;align-items:center;justify-content:center;height:24px;transition:scale 155ms var(--spring),translate 180ms var(--spring)}
.vote-scale .dot{position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px;border-radius:50%;background:var(--idle);box-shadow:0 0 0 3px var(--behind-scale);transition:background-color 140ms,box-shadow 140ms,scale 160ms var(--out)}
.vote-scale .reached .dot{background:var(--accent)}
.vote-scale.unvoted .dot{width:10px;height:10px;margin:-5px;scale:var(--vote-nudge,1);background:var(--behind-scale);box-shadow:inset 0 0 0 1.75px color-mix(in srgb,var(--accent) var(--vote-ring,55%),var(--idle)),0 0 0 2.5px var(--behind-scale)}
.vote-scale.unvoted .reached .dot{background:var(--behind-scale);box-shadow:inset 0 0 0 1.75px var(--accent),0 0 0 2.5px var(--behind-scale)}
.vote-scale .voted .dot{scale:0}
.vote-scale .face{position:relative;display:flex;border-radius:50%}
.vote-scale .face + .face{margin-left:-3px}
.vote-scale .face.me{z-index:1}
.vote-scale .no .spot:has(.face + .face){margin-left:14px}
.vote-scale .extra{position:relative;margin-left:2px;padding:1px 5px;border-radius:9px;background:var(--hover,var(--soft));color:var(--ink);font-size:10px;font-weight:620}
.vote-scale .level{display:block;transition:color 115ms,opacity 115ms,translate 170ms var(--spring)}
.vote-scale.unvoted .level{color:var(--dim,var(--ink))}
.vote-scale .voted .level{color:var(--dim,var(--ink))}
.vote-scale .mine .level{color:var(--tone);font-weight:650}
.vote-scale .bead{position:absolute;z-index:1;top:var(--mid);left:10%;width:0;height:0;pointer-events:none;opacity:0;translate:calc(var(--at) * 20cqi) 0;transition:translate 260ms cubic-bezier(.2,.9,.32,1.09),opacity 120ms}
.vote-scale .bead::before{content:"";position:absolute;width:14px;height:14px;margin:-7px;border-radius:50%;background:var(--preview);transition:scale 200ms var(--spring),background-color 140ms,opacity 140ms}
.vote-scale .stop:active .spot{scale:.86;transition-duration:65ms}
.vote-scale .must .spot::after{content:"";position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px;border-radius:50%;opacity:0;pointer-events:none}
@container (max-width:290px){.vote-scale .face + .face{margin-left:-5px}.vote-scale .extra{margin-left:-2px;padding:1px 3px}}
@container (max-width:239px){.vote-scale .stop:not(.must,.no,.mine,:hover,:focus-visible) .level{opacity:0}.vote-scale .face + .face{margin-left:-8px}}
@media(hover:hover){
.vote-scale:has(.stop:hover){--preview:var(--accent);--fill:calc(var(--at) / 4)}
.vote-scale:has(.no:hover){--at:0;--preview:var(--danger)}
.vote-scale:has(.willing:hover){--at:1}
.vote-scale:has(.interested:hover){--at:2}
.vote-scale:has(.want:hover){--at:3}
.vote-scale:has(.must:hover){--at:4}
.vote-scale:has(.stop:hover)::after{background:var(--preview);opacity:1}
.vote-scale:has(.stop:hover) .bead{opacity:1}
.vote-scale:has(.voted:hover) .bead::before{scale:2.15;opacity:.26}
.vote-scale:has(.stop:hover) .dot{width:8px;height:8px;margin:-4px;scale:1;background:var(--idle);box-shadow:0 0 0 3px var(--behind-scale)}
.vote-scale .stop:has(~ .stop:hover) .dot{background:var(--preview);box-shadow:0 0 0 3px var(--behind-scale)}
.vote-scale .voted .dot,.vote-scale .stop:hover .dot{scale:0}
.vote-scale .stop:hover + .stop:not(.voted) .dot,.vote-scale .stop:not(.voted):has(+ .stop:hover) .dot{scale:1.3}
.vote-scale .stop:hover .level{color:var(--preview);translate:0 1px}
.vote-scale .voted:hover .spot{scale:1.12}
.vote-scale .voted:active .spot{scale:.92}
.vote-scale:has(.no:hover) .stop:not(.no) .spot{translate:2.5px 0}
}
@container (max-width:239px){@media(hover:hover){.vote-scale:has(.stop:hover) .stop:not(.must,.no,:hover) .level{opacity:0}}}
.vote-scale .stop.must.cast .spot{animation:vote-hop-cast 420ms var(--out)}
.vote-scale .stop.must.cast .level{animation:vote-cheer-cast 420ms var(--out)}
.vote-scale .stop.must.cast .spot::after{animation:vote-sparks-cast 520ms 60ms var(--out)}
.vote-scale .stop.no.cast :is(.spot,.level){animation:vote-shake-cast 380ms ease-in-out}
.vote-scale .stop.cast:not(.must,.no) .spot{animation:vote-pop-cast 260ms var(--spring)}
@media(hover:hover){
.vote-scale .must:hover .spot{animation:vote-hop 420ms 70ms var(--out)}
.vote-scale .must:hover .level{animation:vote-cheer 420ms 70ms var(--out)}
.vote-scale .must:hover .spot::after{animation:vote-sparks 520ms 130ms var(--out)}
.vote-scale:has(.must:not(.voted):hover) .bead::before{animation:vote-star 420ms 70ms var(--out)}
.vote-scale .no:hover :is(.spot,.level){animation:vote-shake 380ms 90ms ease-in-out}
.vote-scale:has(.no:hover) .bead::before{animation:vote-shake 380ms 90ms ease-in-out}
}
.vote-scale .cleared :is(.spot,.level),.vote-scale .cleared .spot::after,.vote-scale:has(.cleared:hover) .bead::before{animation:none!important}
@keyframes vote-hop{35%{transform:translateY(-5px)}65%{transform:translateY(1px)}}
@keyframes vote-star{35%{transform:translateY(-5px) scale(1.4,1.25)}65%{transform:translateY(1px) scale(1.15,.85)}}
@keyframes vote-cheer{30%{transform:translateY(1px) rotate(-5deg)}65%{transform:rotate(3deg)}}
@keyframes vote-pop{40%{transform:scale(1.2)}}
@keyframes vote-shake{20%{transform:translateX(-3px)}40%{transform:translateX(3px)}60%{transform:translateX(-2px)}80%{transform:translateX(1.5px)}}
@keyframes vote-sparks{
0%{opacity:1;box-shadow:0 0 var(--accent),0 0 var(--accent),0 0 var(--accent),0 0 var(--accent),0 0 var(--accent),0 0 var(--accent),0 0 var(--accent)}
70%{opacity:1}
100%{opacity:0;box-shadow:0 -21px 0 0 var(--accent),15px -15px 0 0 var(--accent),20px 0 0 0 var(--accent),12px 11px 0 -.5px var(--accent),-12px 11px 0 -.5px var(--accent),-20px 0 0 0 var(--accent),-15px -15px 0 0 var(--accent)}}
@media(max-width:760px) and (hover:none){.vote-scale{--mid:19px}.vote-scale .stop{padding:7px 0 8px}}
`;

// A different name is what makes an animation start over on an element that is already playing it.
const again = style.slice(style.indexOf("@keyframes")).replace(/@keyframes vote-\w+/g, "$&-cast");

/**
 * How the "No" to "Must" line looks and moves, in lists and inside every card and page. Both draw the same elements:
 *
 *   .vote-scale[.vetoed][.unvoted] with --rest (your stop, 0–4) and --reach (where everyone's votes balance, 0–1)
 *     button.stop.<level>[.mine][.voted][.reached][.cast|.cleared]
 *       .spot > i.dot, .face…, small.extra
 *       .level
 *     .bead
 *
 * It sizes itself from its own width. Below 240px only the ends, your vote and the stop you point at keep their label.
 * Pointing at a stop slides the bead there and previews the line. The ends answer with more: "Must" hops and throws
 * sparks, "No" shakes its head while the others lean away. `cast` plays it again for the vote itself, which
 * is all a touch screen sees. It stays until the pointer leaves, so the hover motion under it does not replay.
 * `cleared` keeps a stop still in the same way after its vote was taken back.
 *
 * It needs a size container around it. The first label then starts where the text around it does, and only its tap area
 * reaches past.
 *
 * The frame script embeds this in a template literal, so keep it free of backticks, backslashes and "${".
 */
export const voteScaleStyle = (style + again).replaceAll("\n", "");
