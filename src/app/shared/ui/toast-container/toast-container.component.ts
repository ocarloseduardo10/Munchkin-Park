import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-toast-container',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: `
    <div
      class="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-2 p-4 sm:inset-x-auto sm:right-0 sm:items-end"
      aria-live="polite"
      aria-atomic="true"
    >
      @for (t of toast.toasts(); track t.id) {
        <div
          class="toast-enter pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border bg-white p-4 shadow-2xl"
          [class.border-cta-500]="t.tipo === 'sucesso'"
          [class.border-red-400]="t.tipo === 'erro'"
          [class.border-brand-400]="t.tipo === 'info'"
          [class.border-gold-500]="t.tipo === 'aviso'"
          role="status"
        >
          <span
            class="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full"
            [class.bg-cta-500]="t.tipo === 'sucesso'"
            [class.text-white]="t.tipo === 'sucesso'"
            [class.bg-red-500]="t.tipo === 'erro'"
            [class.text-white]="t.tipo === 'erro'"
            [class.bg-brand-500]="t.tipo === 'info'"
            [class.text-white]="t.tipo === 'info'"
            [class.bg-gold-500]="t.tipo === 'aviso'"
            [class.text-ink-900]="t.tipo === 'aviso'"
          >
            @switch (t.tipo) {
              @case ('sucesso') { <app-icon name="check-circle" [size]="18" /> }
              @case ('erro') { <app-icon name="x-circle" [size]="18" /> }
              @case ('info') { <app-icon name="info" [size]="18" /> }
              @case ('aviso') { <app-icon name="alert" [size]="18" /> }
            }
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold text-ink-800">{{ t.mensagem }}</p>
            @if (t.descricao) {
              <p class="mt-0.5 text-sm text-ink-800/60">{{ t.descricao }}</p>
            }
          </div>
          <button
            class="shrink-0 rounded-lg p-1 text-ink-800/40 transition hover:bg-ink-800/5 hover:text-ink-800"
            (click)="toast.dismiss(t.id)"
            aria-label="Fechar"
          >
            <app-icon name="close" [size]="16" />
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    :host { display: contents; }
    .toast-enter {
      animation: toast-in 0.25s cubic-bezier(0.16, 1, 0.3, 1);
    }
    @keyframes toast-in {
      from { opacity: 0; transform: translateY(12px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
  `,
})
export class ToastContainerComponent {
  readonly toast = inject(ToastService);
}
