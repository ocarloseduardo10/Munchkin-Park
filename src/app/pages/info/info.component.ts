import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PageHeroComponent } from '../../shared/ui/page-hero/page-hero.component';
import { IconComponent } from '../../shared/ui/icon/icon.component';

interface InfoCard {
  titulo: string;
  img: string;
  texto: string;
  etiqueta: string;
  icon: 'sparkles' | 'star' | 'clock';
}

@Component({
  selector: 'app-info',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeroComponent, IconComponent],
  templateUrl: './info.component.html',
  styleUrl: './info.component.css',
})
export class InfoComponent {
  readonly cards: InfoCard[] = [
    {
      titulo: 'Shows no Parque',
      img: 'img/imagens/info01.jpg',
      etiqueta: 'Eventos',
      icon: 'sparkles',
      texto:
        'Acontecerão de 3 em 3 meses, com o objetivo de arrecadação não somente para o parque, mas também para doação a comunidades carentes existentes no país.',
    },
    {
      titulo: 'Parcerias e Cursos',
      img: 'img/imagens/parceria.jpg',
      etiqueta: 'Educação',
      icon: 'star',
      texto:
        'Estamos em contato com a Microsoft e a Intel para ministrar cursos voltados à comunidade carente, com certificação aprovada pelo MEC.',
    },
    {
      titulo: 'Horários',
      img: 'img/imagens/clock.jpg',
      etiqueta: 'Funcionamento',
      icon: 'clock',
      texto:
        'Não fique por fora dos horários: chegue cedo para se divertir mais tempo. Sábado e Domingo, das 10h30 às 21h.',
    },
  ];
}
