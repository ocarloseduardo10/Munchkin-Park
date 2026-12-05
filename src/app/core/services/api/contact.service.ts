import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

const API_BASE = '/api';

/**
 * ContactService — envio real de mensagens de contato.
 * A mensagem é salva no banco de dados do servidor.
 * O sucesso só é informado após confirmação do backend.
 */
@Injectable({ providedIn: 'root' })
export class ContactService {
  private readonly http = inject(HttpClient);

  enviar(data: {
    nome: string; email: string; assunto: string; mensagem: string;
    /** Honeypot anti-bot (campo oculto — deve vir vazio de humanos). */
    website?: string;
    /** Milissegundos decorridos desde o carregamento do form (anti-bot). */
    decorridoMs?: number;
  }): Observable<{ ok: boolean; id: number; message: string }> {
    return this.http.post<{ ok: boolean; id: number; message: string }>(`${API_BASE}/contato`, data);
  }
}
