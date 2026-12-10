import { Component, input } from '@angular/core';

@Component({
  selector: 'app-sync-indicator',
  host: { class: 'sync-indicator' },
  template: `
    <span tabindex="0" role="img" [attr.aria-label]="issue() ? 'Requiere revisión: ' + issue() : 'Por sincronizar'"
      [class.has-issue]="issue()" class="sync-indicator__icon">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <path d="M20 7v5h-5M4 17v-5h5M6 8a7 7 0 0 1 12-1l2 5M4 12l2 5a7 7 0 0 0 12-1"/>
        @if (issue()) { <path d="M12 8v5m0 2v1"/> }
      </svg>
    </span>
    <span class="sync-indicator__tip" aria-hidden="true">{{ issue() || 'Por sincronizar' }}</span>
  `,
  styles: [`
    :host { display: inline-flex; position: relative; vertical-align: middle; }
    .sync-indicator__icon { display: inline-grid; place-items: center; width: 1.45rem; height: 1.45rem; color: #49617d; border-radius: .35rem; }
    .sync-indicator__icon.has-issue { color: #a13322; }
    .sync-indicator__icon:focus-visible { outline: 2px solid var(--color-brand-blue); }
    .sync-indicator__tip { display: none; position: absolute; right: 0; bottom: 100%; z-index: 3; width: max-content; max-width: min(14rem, 55vw); background: #20304a; color: white; padding: .35rem .55rem; border-radius: .35rem; font-size: .75rem; line-height: 1.25; pointer-events: none; }
    :host(:hover) .sync-indicator__tip, :host(:focus-within) .sync-indicator__tip { display: block; }
  `],
})
export class SyncIndicator {
  readonly issue = input<string>();
}
