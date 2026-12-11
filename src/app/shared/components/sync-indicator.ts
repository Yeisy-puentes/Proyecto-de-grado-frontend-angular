import { Component, ElementRef, OnDestroy, inject, input, viewChild } from '@angular/core';

@Component({
  selector: 'app-sync-indicator',
  host: {
    class: 'sync-indicator',
    '(pointerenter)': 'show()',
    '(pointerleave)': 'hideUnlessFocused()',
    '(focusin)': 'show()',
    '(focusout)': 'hide()',
    '(click)': 'showFromClick($event)',
    '(keydown.escape)': 'escape($event)',
  },
  template: `
    <span #anchor tabindex="0" role="img" [attr.aria-label]="issue() ? 'Requiere revisión: ' + issue() : 'Por sincronizar'"
      [class.has-issue]="issue()" class="sync-indicator__icon">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <path d="M20 7v5h-5M4 17v-5h5M6 8a7 7 0 0 1 12-1l2 5M4 12l2 5a7 7 0 0 0 12-1"/>
        @if (issue()) { <path d="M12 8v5m0 2v1"/> }
      </svg>
    </span>
    <span #tip popover="manual" hidden class="sync-indicator__tip" aria-hidden="true">{{ issue() || 'Por sincronizar' }}</span>
  `,
  styles: [`
    :host { display: inline-flex; position: relative; vertical-align: middle; }
    .sync-indicator__icon { display: inline-grid; place-items: center; width: 1.45rem; height: 1.45rem; color: #49617d; border-radius: .35rem; }
    .sync-indicator__icon.has-issue { color: #a13322; }
    .sync-indicator__icon:focus-visible { outline: 2px solid var(--color-brand-blue); }
    .sync-indicator__tip { position: fixed; inset: auto; z-index: 100; margin: 0; width: max-content;
      max-width: min(18rem, calc(100vw - 16px)); background: #20304a; color: #fff; border: 0;
      padding: .42rem .64rem; border-radius: .45rem; font-size: .78rem; font-weight: 500; line-height: 1.35;
      overflow-wrap: anywhere; box-shadow: 0 3px 10px #20304a33; pointer-events: none; }
    .sync-indicator__tip[hidden] { display: none; }
  `],
})
export class SyncIndicator implements OnDestroy {
  readonly issue = input<string>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly anchor = viewChild.required<ElementRef<HTMLElement>>('anchor');
  private readonly tip = viewChild.required<ElementRef<HTMLElement>>('tip');
  private active?: {tip:HTMLElement; win:Window; native:boolean; anchor:HTMLElement};

  protected show(): void {
    if (this.active) return;
    const tip = this.tip().nativeElement, anchor = this.anchor().nativeElement;
    const doc = anchor.ownerDocument, win = doc.defaultView;
    if (!win) return;
    const native = typeof tip.showPopover === 'function';
    tip.hidden = false;
    if (native) tip.showPopover();
    else doc.body.append(tip); // Bypass the scrolling table's clipping on older browsers.
    this.active = {tip, win, native, anchor};
    this.place();
    win.addEventListener('scroll',this.place,true);
    win.addEventListener('resize',this.place);
  }
  private readonly place = ():void => {
    const active=this.active;
    if(!active)return;
    const {tip,win,anchor}=active;
    const box=anchor.getBoundingClientRect();
    const viewport=anchor.ownerDocument.documentElement;
    const width=viewport.clientWidth||win.innerWidth, height=viewport.clientHeight||win.innerHeight;
    if (box.right<0 || box.left>width || box.bottom<0 || box.top>height){this.hide();return;}
    const left=Math.max(8,Math.min(width-tip.offsetWidth-8,box.left+(box.width-tip.offsetWidth)/2));
    const above=box.top-tip.offsetHeight-6;
    const top=Math.max(8,Math.min(height-tip.offsetHeight-8,above>=8?above:box.bottom+6));
    tip.style.left=left+'px';
    tip.style.top=top+'px';
  };
  protected hideUnlessFocused(): void {
    if (this.active?.anchor !== this.host.nativeElement.ownerDocument.activeElement) this.hide();
  }
  protected showFromClick(event: Event): void { event.stopPropagation(); this.show(); }
  protected escape(event: Event): void {
    if(this.active){event.stopPropagation();this.hide();}
  }
  protected hide(): void {
    const active=this.active;
    if(!active)return;
    this.active=undefined;
    active.win.removeEventListener('scroll',this.place,true);
    active.win.removeEventListener('resize',this.place);
    if(active.native)active.tip.hidePopover();
    else this.host.nativeElement.append(active.tip);
    active.tip.hidden=true;
  }
  ngOnDestroy(): void { this.hide(); }
}
