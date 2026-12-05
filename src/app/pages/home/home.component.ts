import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  viewChildren,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { DataService } from '../../core/services/data.service';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { RealPipe } from '../../shared/pipes/real.pipe';

interface Slide {
  video: string;
  poster: string;
  titulo: string;
  texto: string;
  cta?: { label: string; link: string; variant: 'primary' | 'ghost' };
}

@Component({
  selector: 'app-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, RealPipe],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css',
})
export class HomeComponent {
  private readonly data = inject(DataService);
  readonly destroyRef = inject(DestroyRef);

  readonly brinquedos = computed(() => this.data.brinquedos().slice(0, 3));
  readonly camisetas = computed(() => this.data.camisetas());
  readonly ingressoDia = computed(() =>
    this.data.ingressos().find((i) => i.tipo === 'dia_util'),
  );
  readonly ingressoFim = computed(() =>
    this.data.ingressos().find((i) => i.tipo === 'fim_de_semana'),
  );

  /**
   * CORREÇÃO de performance: apenas o vídeo ativo tem preload="auto".
   * Os demais usam preload="none" para não baixar ~31MB de vídeo de uma vez.
   * Adicionamos poster (imagem de capa) para preview sem baixar o vídeo.
   */
  readonly slides: Slide[] = [
    {
      video: 'videos/MyVideo1.mp4',
      poster: 'img/imagens/parkRender.jpg',
      titulo: 'Munchkin Park',
      texto: 'O Parque Preferido dos Adolescentes. Venha conhecer!',
      cta: { label: 'Comprar Ingressos', link: '/ingressos', variant: 'primary' },
    },
    {
      video: 'videos/MyVideo2.mp4',
      poster: 'img/imagens/criancafeliz.jpg',
      titulo: 'Adrenalina na veia!',
      texto: 'Os brinquedos que fazem sucesso e arrancam gritos de alegria.',
      cta: { label: 'Comprar Ingressos', link: '/ingressos', variant: 'primary' },
    },
    {
      video: 'videos/MyVideo3.mp4',
      poster: 'img/imagens/child-Render.jpg',
      titulo: 'Gostou dos Brinquedos?',
      texto: 'Venha se divertir também. A diversão começa aqui.',
      cta: { label: 'Comprar Ingressos', link: '/ingressos', variant: 'primary' },
    },
  ];

  readonly ativo = signal(0);
  readonly pausado = signal(false);
  private readonly videos = viewChildren<ElementRef<HTMLVideoElement>>('videoRef');
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  // Verifica preferência de movimento reduzido (acessibilidade).
  private readonly reducedMotion = this.isBrowser
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

  constructor() {
    // Reproduz apenas o vídeo do slide ativo; pausa os demais.
    effect(() => {
      if (!this.isBrowser) return;
      const idx = this.ativo();
      this.videos().forEach((ref, i) => {
        const el = ref.nativeElement;
        if (i === idx && !this.pausado() && !this.reducedMotion) {
          el.currentTime = 0;
          void el.play().catch(() => {});
        } else {
          el.pause();
        }
      });
    });

    // Auto-avanço a cada 7s (apenas no navegador, respeitando reduced motion).
    if (this.isBrowser && !this.reducedMotion) {
      const id = setInterval(() => {
        if (!this.pausado()) this.proximo();
      }, 7000);
      this.destroyRef.onDestroy(() => clearInterval(id));
    }
  }

  irPara(i: number): void {
    this.ativo.set(i);
  }
  proximo(): void {
    this.ativo.update((v) => (v + 1) % this.slides.length);
  }
  anterior(): void {
    this.ativo.update((v) => (v - 1 + this.slides.length) % this.slides.length);
  }
  togglePausar(): void {
    this.pausado.update((v) => !v);
  }

  readonly outrosBrinquedos = [
    'Barca', 'Trem Fantasma', 'Roda Gigante', 'Tapete Voador',
    'Casa dos Espelhos', 'Montanha Russa Invertida', 'RaskaPuska',
    'AutoPista', 'Free Fall', 'Big Tower', 'Império das Águas',
  ];
}
