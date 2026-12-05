import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * PageHero — cabeçalho de página reutilizável com título, subtítulo e
 * opcionalmente uma imagem de fundo. Usa signal inputs (Angular 19).
 */
@Component({
  selector: 'app-page-hero',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="relative isolate overflow-hidden bg-ink-800 pt-28 pb-12 text-white sm:pt-32 sm:pb-16"
    >
      @if (imgBg()) {
        <img
          [src]="imgBg()"
          alt=""
          class="absolute inset-0 -z-10 h-full w-full object-cover opacity-30"
          loading="lazy"
        />
      }
      <div class="absolute inset-0 -z-10 bg-gradient-to-b from-ink-900/40 to-ink-800/90"></div>
      <div class="absolute inset-0 -z-10 bg-dots opacity-40"></div>
      <div class="container-app" [class.text-center]="centralizado()">
        <div [class]="centralizado() ? 'mx-auto max-w-3xl' : 'max-w-3xl'">
          <div class="chip bg-brand-500/20 text-brand-300">{{ etiqueta() }}</div>
          <h1 class="mt-4 font-display text-3xl font-bold leading-tight sm:text-5xl">{{ titulo() }}</h1>
          @if (subtitulo()) {
            <p class="mt-4 text-base text-white/70 sm:text-lg">{{ subtitulo() }}</p>
          }
        </div>
      </div>
    </section>
  `,
})
export class PageHeroComponent {
  readonly etiqueta = input<string>('');
  readonly titulo = input<string>('');
  readonly subtitulo = input<string>('');
  readonly imgBg = input<string>('');
  readonly centralizado = input<boolean>(true);
}
