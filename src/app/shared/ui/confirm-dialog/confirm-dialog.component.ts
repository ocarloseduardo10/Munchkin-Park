import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { IconComponent } from '../icon/icon.component';

/**
 * ConfirmDialog — modal de confirmação acessível (signal inputs + outputs).
 * Substitui o SweetAlert de confirmação do site original.
 */
@Component({
  selector: 'app-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: `
    @if (aberto()) {
      <div
        class="fixed inset-0 z-[90] flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="titulo()"
      >
        <div class="absolute inset-0 bg-ink-950/60 backdrop-blur-sm" (click)="cancelar.emit()"></div>
        <div class="relative w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
          <div class="flex items-start gap-4">
            <span
              class="grid h-11 w-11 shrink-0 place-items-center rounded-full"
              [class.bg-red-100]="perigo()"
              [class.text-red-500]="perigo()"
              [class.bg-brand-100]="!perigo()"
              [class.text-brand-600]="!perigo()"
            >
              <app-icon [name]="perigo() ? 'alert' : 'info'" [size]="22" />
            </span>
            <div class="min-w-0">
              <h3 class="font-display text-lg font-semibold">{{ titulo() }}</h3>
              <p class="mt-1 text-sm text-ink-800/70">{{ mensagem() }}</p>
            </div>
          </div>
          <div class="mt-6 flex justify-end gap-2">
            <button class="btn-outline btn-sm" (click)="cancelar.emit()">Cancelar</button>
            <button
              class="btn btn-sm px-5 py-2.5 text-white"
              [class]="perigo() ? 'bg-red-500 hover:bg-red-600' : 'bg-brand-500 hover:bg-brand-600'"
              (click)="confirmar.emit()"
            >
              {{ textoConfirmar() }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class ConfirmDialogComponent {
  readonly aberto = input<boolean>(false);
  readonly titulo = input<string>('Confirmar ação');
  readonly mensagem = input<string>('');
  readonly textoConfirmar = input<string>('Confirmar');
  readonly perigo = input<boolean>(true);
  readonly confirmar = output<void>();
  readonly cancelar = output<void>();
}
