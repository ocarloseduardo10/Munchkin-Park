import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PageHeroComponent } from '../../shared/ui/page-hero/page-hero.component';
import { IconComponent } from '../../shared/ui/icon/icon.component';

@Component({
  selector: 'app-sobre',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeroComponent, IconComponent],
  templateUrl: './sobre.component.html',
  styleUrl: './sobre.component.css',
})
export class SobreComponent {
  readonly valores = [
    {
      icon: 'check-circle' as const,
      titulo: 'Segurança',
      texto: 'Brinquedos revisados periodicamente, com equipe técnica dedicada à manutenção e inspeção.',
    },
    {
      icon: 'sparkles' as const,
      titulo: 'Alegria',
      texto: 'Um parque pensado para crianças e jovens, com o objetivo de trazer felicidade à garotada.',
    },
    {
      icon: 'star' as const,
      titulo: 'Inovação',
      texto: 'Inspirado nos maiores parques do mundo, buscamos algo novo e fazemos a diferença todos os dias.',
    },
    {
      icon: 'map-pin' as const,
      titulo: 'Brasilidade',
      texto: 'Alegria e união do povo brasileiro, traduzidas em cada atração e atendimento.',
    },
  ];
}
