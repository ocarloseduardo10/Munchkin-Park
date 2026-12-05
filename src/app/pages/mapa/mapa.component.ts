import { ChangeDetectionStrategy, Component, PLATFORM_ID, effect, inject, signal, computed } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { PageHeroComponent } from '../../shared/ui/page-hero/page-hero.component';
import { IconComponent, IconName } from '../../shared/ui/icon/icon.component';

const API_BASE = '/api';

interface PontoMapa {
  tipo: string;
  id?: number;
  nome: string;
  descricao?: string;
  img?: string;
  status?: string;
  x: number;
  y: number;
}

/** Árvores decorativas do mapa SVG (bosques nas bordas). */
const ARVORES = [
  { x: 6, y: 12 }, { x: 9, y: 8 }, { x: 12, y: 5 }, { x: 40, y: 8 }, { x: 44, y: 6 },
  { x: 48, y: 4 }, { x: 60, y: 7 }, { x: 65, y: 10 }, { x: 68, y: 5 }, { x: 30, y: 5 },
  { x: 26, y: 7 }, { x: 34, y: 10 }, { x: 55, y: 4 }, { x: 95, y: 55 }, { x: 92, y: 60 },
  { x: 96, y: 66 }, { x: 20, y: 70 }, { x: 24, y: 74 }, { x: 90, y: 70 }, { x: 86, y: 72 },
  { x: 70, y: 68 }, { x: 66, y: 72 }, { x: 5, y: 30 }, { x: 4, y: 40 }, { x: 6, y: 50 },
];

@Component({
  selector: 'app-mapa',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  templateUrl: './mapa.component.html',
  styleUrl: './mapa.component.css',
})
export class MapaComponent {
  private readonly http = inject(HttpClient);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly pontos = signal<PontoMapa[]>([]);
  readonly filtroAtivo = signal<string>('todos');
  readonly selecionado = signal<PontoMapa | null>(null);
  readonly arvores = ARVORES;

  readonly pontosFiltrados = computed(() => {
    const f = this.filtroAtivo();
    if (f === 'todos') return this.pontos();
    return this.pontos().filter((p) => p.tipo === f);
  });

  readonly filtros: { id: string; label: string; icon: IconName }[] = [
    { id: 'todos', label: 'Todos', icon: 'map' },
    { id: 'brinquedo', label: 'Brinquedos', icon: 'sparkles' },
    { id: 'banheiro', label: 'Banheiros', icon: 'home' },
    { id: 'alimentacao', label: 'Alimentação', icon: 'package' },
    { id: 'loja', label: 'Lojas', icon: 'shirt' },
    { id: 'primeiros_socorros', label: 'Primeiros Socorros', icon: 'alert' },
    { id: 'estacionamento', label: 'Estacionamento', icon: 'map-pin' },
  ];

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
    this.http.get<PontoMapa[]>(`${API_BASE}/mapa`).subscribe({
      next: (data) => this.pontos.set(data),
      error: () => {},
    });
  }

  setFiltro(id: string): void {
    this.filtroAtivo.set(id);
  }

  selecionar(p: PontoMapa): void {
    this.selecionado.set(p);
  }

  fechar(): void {
    this.selecionado.set(null);
  }

  /** Rótulo amigável do tipo (modal). */
  tipoRotulo(tipo: string): string {
    const rotulos: Record<string, string> = {
      brinquedo: 'Brinquedo',
      banheiro: 'Banheiro',
      alimentacao: 'Alimentação',
      loja: 'Loja',
      primeiros_socorros: 'Primeiros Socorros',
      estacionamento: 'Estacionamento',
      entrada: 'Entrada',
    };
    return rotulos[tipo] ?? 'Ponto de interesse';
  }

  getCorTipo(tipo: string): string {
    const cores: Record<string, string> = {
      brinquedo: 'bg-brand-500',
      banheiro: 'bg-blue-500',
      alimentacao: 'bg-orange-500',
      loja: 'bg-pink-500',
      primeiros_socorros: 'bg-red-500',
      estacionamento: 'bg-gray-500',
      entrada: 'bg-green-600',
    };
    return cores[tipo] ?? 'bg-ink-800';
  }

  getIconTipo(tipo: string): IconName {
    const icons: Record<string, IconName> = {
      brinquedo: 'sparkles',
      banheiro: 'home',
      alimentacao: 'package',
      loja: 'shirt',
      primeiros_socorros: 'alert',
      estacionamento: 'map-pin',
      entrada: 'ticket',
    };
    return icons[tipo] ?? 'map-pin';
  }
}
