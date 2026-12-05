import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../shared/ui/icon/icon.component';

@Component({
  selector: 'app-not-found',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent],
  template: `
    <section class="grid min-h-[80vh] place-items-center bg-ink-900 px-4 pt-20 text-center text-white">
      <div>
        <div class="mx-auto grid h-20 w-20 place-items-center rounded-3xl bg-festive shadow-glow">
          <app-icon name="sparkles" [size]="36" />
        </div>
        <p class="mt-6 font-display text-7xl font-bold text-festive">404</p>
        <h1 class="mt-2 font-display text-2xl font-bold sm:text-3xl">Atração não encontrada</h1>
        <p class="mx-auto mt-3 max-w-md text-white/60">
          Parece que esse brinquedo saiu de circulação. Que tal voltar para o início?
        </p>
        <a routerLink="/home" class="btn-primary btn-lg mt-8 inline-flex">
          <app-icon name="home" [size]="20" /> Voltar ao início
        </a>
      </div>
    </section>
  `,
})
export class NotFoundComponent {}
