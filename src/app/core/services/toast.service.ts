import { Injectable, signal } from '@angular/core';

export type ToastTipo = 'sucesso' | 'erro' | 'info' | 'aviso';

export interface Toast {
  id: number;
  tipo: ToastTipo;
  mensagem: string;
  descricao?: string;
}

/**
 * ToastService — notificações leves (substituto do SweetAlert do site original).
 * Fila baseada em signals; os toasts somem automaticamente.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private _contador = 0;
  readonly toasts = signal<Toast[]>([]);

  show(tipo: ToastTipo, mensagem: string, descricao?: string, duracao = 4000): void {
    const id = ++this._contador;
    this.toasts.update((lista) => [...lista, { id, tipo, mensagem, descricao }]);
    if (duracao > 0) {
      setTimeout(() => this.dismiss(id), duracao);
    }
  }

  sucesso(mensagem: string, descricao?: string): void {
    this.show('sucesso', mensagem, descricao);
  }
  erro(mensagem: string, descricao?: string): void {
    this.show('erro', mensagem, descricao, 6000);
  }
  info(mensagem: string, descricao?: string): void {
    this.show('info', mensagem, descricao);
  }
  aviso(mensagem: string, descricao?: string): void {
    this.show('aviso', mensagem, descricao);
  }

  dismiss(id: number): void {
    this.toasts.update((lista) => lista.filter((t) => t.id !== id));
  }
}
