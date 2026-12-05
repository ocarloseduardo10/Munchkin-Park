import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { adminGuard } from './core/guards/admin.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'home' },

  // --- Páginas públicas ---
  {
    path: 'home',
    title: 'Munchkin Park — Início',
    loadComponent: () => import('./pages/home/home.component').then((m) => m.HomeComponent),
  },
  {
    path: 'sobre',
    title: 'Sobre — Munchkin Park',
    loadComponent: () => import('./pages/sobre/sobre.component').then((m) => m.SobreComponent),
  },
  {
    path: 'contatos',
    title: 'Contatos — Munchkin Park',
    loadComponent: () => import('./pages/contatos/contatos.component').then((m) => m.ContatosComponent),
  },
  {
    path: 'info',
    title: 'Informações — Munchkin Park',
    loadComponent: () => import('./pages/info/info.component').then((m) => m.InfoComponent),
  },
  {
    path: 'brinquedos',
    title: 'Brinquedos — Munchkin Park',
    loadComponent: () => import('./pages/brinquedos/brinquedos.component').then((m) => m.BrinquedosComponent),
  },
  {
    path: 'mapa',
    title: 'Mapa — Munchkin Park',
    loadComponent: () => import('./pages/mapa/mapa.component').then((m) => m.MapaComponent),
  },

  // --- Loja (autenticada) ---
  {
    path: 'camisetas',
    title: 'Loja — Camisetas',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/camisetas/camisetas.component').then((m) => m.CamisetasComponent),
  },
  {
    path: 'ingressos',
    title: 'Ingressos — Munchkin Park',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/ingressos/ingressos.component').then((m) => m.IngressosComponent),
  },
  {
    path: 'carrinho',
    title: 'Carrinho — Munchkin Park',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/carrinho/carrinho.component').then((m) => m.CarrinhoComponent),
  },
  {
    path: 'meus-ingressos',
    title: 'Meus Ingressos — Munchkin Park',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/meus-ingressos/meus-ingressos.component').then((m) => m.MeusIngressosComponent),
  },

  // --- Autenticação ---
  {
    path: 'login',
    title: 'Login — Munchkin Park',
    loadComponent: () => import('./pages/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'cadastro',
    title: 'Cadastro — Munchkin Park',
    loadComponent: () => import('./pages/cadastro/cadastro.component').then((m) => m.CadastroComponent),
  },

  // --- Área do cliente ---
  {
    path: 'cliente',
    title: 'Minha Conta — Munchkin Park',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/cliente/cliente-configuracoes.component').then((m) => m.ClienteConfiguracoesComponent),
  },
  {
    path: 'cliente/pedidos',
    title: 'Meus Pedidos — Munchkin Park',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/cliente/cliente-pedidos.component').then((m) => m.ClientePedidosComponent),
  },

  // --- Área administrativa ---
  {
    path: 'admin',
    title: 'Administração — Munchkin Park',
    canActivate: [adminGuard],
    loadComponent: () => import('./pages/admin/admin.component').then((m) => m.AdminComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./pages/admin/dashboard/admin-dashboard.component').then((m) => m.AdminDashboardComponent),
      },
      {
        path: 'brinquedos',
        loadComponent: () =>
          import('./pages/admin/brinquedos/admin-brinquedos.component').then((m) => m.AdminBrinquedosComponent),
      },
      {
        path: 'brinquedos/novo',
        loadComponent: () =>
          import('./pages/admin/brinquedos/brinquedo-form.component').then((m) => m.BrinquedoFormComponent),
      },
      {
        path: 'brinquedos/:id/editar',
        loadComponent: () =>
          import('./pages/admin/brinquedos/brinquedo-form.component').then((m) => m.BrinquedoFormComponent),
      },
      {
        path: 'camisetas',
        loadComponent: () =>
          import('./pages/admin/camisetas/admin-camisetas.component').then((m) => m.AdminCamisetasComponent),
      },
      {
        path: 'camisetas/novo',
        loadComponent: () =>
          import('./pages/admin/camisetas/camiseta-form.component').then((m) => m.CamisetaFormComponent),
      },
      {
        path: 'camisetas/:id/editar',
        loadComponent: () =>
          import('./pages/admin/camisetas/camiseta-form.component').then((m) => m.CamisetaFormComponent),
      },
      {
        path: 'usuarios',
        loadComponent: () =>
          import('./pages/admin/usuarios/admin-usuarios.component').then((m) => m.AdminUsuariosComponent),
      },
      {
        path: 'usuarios/novo',
        title: 'Novo usuário — Admin',
        loadComponent: () =>
          import('./pages/admin/usuarios/usuario-form.component').then((m) => m.UsuarioFormComponent),
      },
      {
        path: 'usuarios/:id/editar',
        loadComponent: () =>
          import('./pages/admin/usuarios/usuario-form.component').then((m) => m.UsuarioFormComponent),
      },
      {
        path: 'manutencao',
        title: 'Manutenção — Admin',
        loadComponent: () =>
          import('./pages/admin/manutencao/admin-manutencao.component').then((m) => m.AdminManutencaoComponent),
      },
      {
        path: 'cupons',
        title: 'Cupons — Admin',
        loadComponent: () =>
          import('./pages/admin/cupons/admin-cupons.component').then((m) => m.AdminCuponsComponent),
      },
      {
        path: 'ingressos',
        title: 'Ingressos — Admin',
        loadComponent: () =>
          import('./pages/admin/ingressos/admin-ingressos.component').then((m) => m.AdminIngressosComponent),
      },
      {
        path: 'pedidos',
        title: 'Pedidos — Admin',
        loadComponent: () =>
          import('./pages/admin/pedidos/admin-pedidos.component').then((m) => m.AdminPedidosComponent),
      },
    ],
  },

  // --- 404 ---
  {
    path: '**',
    title: 'Página não encontrada — Munchkin Park',
    loadComponent: () => import('./pages/not-found/not-found.component').then((m) => m.NotFoundComponent),
  },
];
