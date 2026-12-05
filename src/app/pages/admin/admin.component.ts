import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { PERFIL_LABEL } from '../../core/models';

interface ItemMenu {
  label: string;
  link: string;
  icon: 'dashboard' | 'sparkles' | 'shirt' | 'users' | 'wrench' | 'tag' | 'ticket' | 'package';
  exato: boolean;
}

@Component({
  selector: 'app-admin',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent],
  templateUrl: './admin.component.html',
  styleUrl: './admin.component.css',
})
export class AdminComponent {
  readonly auth = inject(AuthService);
  readonly perfilLabel = PERFIL_LABEL;

  readonly menuOpen = signal(false);

  readonly inicial = computed(
    () => this.auth.user()?.nome.charAt(0).toUpperCase() ?? '',
  );

  readonly menu: ItemMenu[] = [
    { label: 'Dashboard', link: '/admin/dashboard', icon: 'dashboard', exato: false },
    { label: 'Pedidos', link: '/admin/pedidos', icon: 'package', exato: false },
    { label: 'Brinquedos', link: '/admin/brinquedos', icon: 'sparkles', exato: false },
    { label: 'Camisetas', link: '/admin/camisetas', icon: 'shirt', exato: false },
    { label: 'Usuários', link: '/admin/usuarios', icon: 'users', exato: false },
    { label: 'Manutenção', link: '/admin/manutencao', icon: 'wrench', exato: false },
    { label: 'Cupons', link: '/admin/cupons', icon: 'tag', exato: false },
    { label: 'Ingressos', link: '/admin/ingressos', icon: 'ticket', exato: false },
  ];

  toggleMenu(): void {
    this.menuOpen.update((v) => !v);
  }
  closeMenu(): void {
    this.menuOpen.set(false);
  }
}
