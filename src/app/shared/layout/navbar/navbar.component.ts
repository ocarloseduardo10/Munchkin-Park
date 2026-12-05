import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { CartService } from '../../../core/services/cart.service';
import { PERFIL_LABEL } from '../../../core/models';
import { IconComponent } from '../../ui/icon/icon.component';

@Component({
  selector: 'app-navbar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, IconComponent],
  templateUrl: './navbar.component.html',
  styleUrl: './navbar.component.css',
})
export class NavBarComponent {
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);
  readonly cart = inject(CartService);

  readonly perfilLabel = PERFIL_LABEL;

  /** Inicial do nome do usuário (para avatar), segura contra null. */
  readonly inicial = computed(
    () => this.auth.user()?.nome.charAt(0).toUpperCase() ?? '',
  );

  /** URL atual reativa para decidir transparência e link ativo. */
  readonly urlAtual = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map(() => this.router.url),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  readonly isHome = computed(() => {
    const u = this.urlAtual();
    return u === '/' || u.startsWith('/home');
  });

  readonly scrolled = signal(false);
  readonly mobileOpen = signal(false);

  /** Navbar transparente apenas na home, não rolada e com menu fechado. */
  readonly transparente = computed(
    () => this.isHome() && !this.scrolled() && !this.mobileOpen(),
  );

  readonly lojaAtivo = computed(() => {
    const u = this.urlAtual();
    return u.startsWith('/camisetas') || u.startsWith('/ingressos') || u.startsWith('/carrinho');
  });

  @HostListener('window:scroll')
  onScroll(): void {
    this.scrolled.set(window.scrollY > 40);
  }

  toggleMobile(): void {
    this.mobileOpen.update((v) => !v);
  }

  closeMobile(): void {
    this.mobileOpen.set(false);
  }

  logout(): void {
    this.closeMobile();
    this.auth.logout();
  }
}
