// Importa inject para usar serviços dentro do guard
import { inject } from '@angular/core';

// Importa CanActivateFn e Router para proteger rotas
import { CanActivateFn, Router } from '@angular/router';

// Importa o serviço de autenticação
import { AuthService } from '../services/auth.service';

// Guard que permite acesso apenas para quem entrou como admin ou visitante
export const authGuard: CanActivateFn = () => {

  // Injeta o serviço de autenticação
  const authService = inject(AuthService);

  // Injeta o Router para redirecionar o usuário
  const router = inject(Router);

  // Se o usuário estiver logado, libera a rota
  if (authService.estaLogado()) {
    return true;
  }

  // Se não estiver logado, manda para a tela de login
  router.navigate(['/login']);

  // Bloqueia a rota
  return false;
};