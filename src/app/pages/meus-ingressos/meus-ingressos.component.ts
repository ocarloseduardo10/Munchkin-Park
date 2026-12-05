import { ChangeDetectionStrategy, Component, PLATFORM_ID, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TicketsService, IngressoComprado } from '../../core/services/api/tickets.service';
import { PageHeroComponent } from '../../shared/ui/page-hero/page-hero.component';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { DataBrPipe } from '../../shared/pipes/data-br.pipe';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';

@Component({
  selector: 'app-meus-ingressos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, DataBrPipe],
  templateUrl: './meus-ingressos.component.html',
  styleUrl: './meus-ingressos.component.css',
})
export class MeusIngressosComponent {
  private readonly ticketsService = inject(TicketsService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly sanitizer = inject(DomSanitizer);

  readonly ingressos = signal<IngressoComprado[]>([]);
  readonly carregando = signal(true);
  readonly ingressoSelecionado = signal<IngressoComprado | null>(null);

  constructor() {
    if (this.isBrowser) {
      let init = false;
      effect(() => {
        if (init) return;
        init = true;
        this.carregar();
      });
    }
  }

  private carregar(): void {
    this.ticketsService.meusIngressos().subscribe({
      next: (data) => {
        this.ingressos.set(data);
        this.carregando.set(false);
      },
      error: () => { this.carregando.set(false); },
    });
  }

  verQr(ingresso: IngressoComprado): void {
    this.ingressoSelecionado.set(ingresso);
  }

  fecharQr(): void {
    this.ingressoSelecionado.set(null);
  }

  /**
   * QR Code como SafeUrl — APENAS após validar o formato esperado.
   *
   * Segurança (v3.3): `bypassSecurityTrustUrl` aceita QUALQUER URL — um valor
   * adulterado no banco/API (`javascript:...`) seria injetado em [src] → XSS.
   * O servidor gera data URLs PNG do qrcode; aqui garantimos o prefixo e o
   * alfabeto base64 antes do bypass. Qualquer coisa fora do padrão vira um
   * placeholder neutro (nunca é renderizado como URL ativa).
   */
  getQrSafe(ingresso: IngressoComprado): SafeUrl {
    const qr = ingresso.qrCode ?? '';
    if (/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(qr)) {
      return this.sanitizer.bypassSecurityTrustUrl(qr);
    }
    return this.sanitizer.bypassSecurityTrustUrl('');
  }

  /** True se o ingresso tem QR válido (para fallback visual no template). */
  temQrValido(ingresso: IngressoComprado): boolean {
    return /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(ingresso.qrCode ?? '');
  }
}
