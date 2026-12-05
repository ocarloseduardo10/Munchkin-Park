import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

const API_BASE = '/api';

export interface IngressoComprado {
  id: number;
  codigo: string;
  qrCode: string;
  dataVisita: string;
  status: string;
  usadoEm: string | null;
  ingressoNome: string;
  tipo: string;
  img: string;
  criadoEm: string;
}

export interface CompraIngressoResponse {
  pedidoId: number;
  total: number;
  ingressos: { codigo: string; qrCode: string; dataVisita: string }[];
}

/**
 * TicketsService — compra de ingressos com QR Code + histórico.
 * O PREÇO é validado no servidor (nunca do cliente).
 */
@Injectable({ providedIn: 'root' })
export class TicketsService {
  private readonly http = inject(HttpClient);

  /** Compra ingressos — servidor define o preço, gera QR Code. */
  comprar(ingressoTipoId: number, quantidade: number, dataVisita: string): Observable<CompraIngressoResponse> {
    return this.http.post<CompraIngressoResponse>(`${API_BASE}/ingressos/comprar`, {
      ingressoTipoId, quantidade, dataVisita,
    });
  }

  /** Lista ingressos do usuário logado (com QR Code). */
  meusIngressos(): Observable<IngressoComprado[]> {
    return this.http.get<IngressoComprado[]>(`${API_BASE}/ingressos/meus`);
  }

  /** Admin: valida um ingresso na entrada do parque. */
  validar(codigo: string): Observable<{ ok: boolean; message: string }> {
    return this.http.post<{ ok: boolean; message: string }>(`${API_BASE}/ingressos/validar`, { codigo });
  }
}
