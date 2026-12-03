// Importa Injectable para transformar esta classe em um serviço do Angular
import { Injectable } from '@angular/core';

// Define os tipos de perfil que o sistema aceita
export type PerfilUsuario = 'admin' | 'visitante';

// Define a estrutura dos dados do usuário logado
export interface UsuarioLogado {
  nome: string;
  sobrenome: string;
  idade: number;
  cpf: string;
  usuario: string;
  perfil: PerfilUsuario;
  fotoUrl: string;
}

// Define a estrutura de uma conta administradora cadastrada
export interface ContaAdmin {
  nome: string;
  sobrenome: string;
  idade: number;
  cpf: string;
  usuario: string;
  senha: string;
  perfil: PerfilUsuario;
  fotoUrl: string;
}

// Define a estrutura dos dados usados para atualizar uma conta admin
export interface AtualizarContaAdmin {
  nome: string;
  sobrenome: string;
  idade: number;
  cpf: string;
  usuario: string;
  senha: string;
  fotoUrl: string;
}

// Define que este serviço estará disponível para toda a aplicação
@Injectable({
  providedIn: 'root'
})
export class AuthService {

  // Armazena tentativas de login (IP/ID -> { count, windowStart })
  private loginAttempts = new Map<string, { count: number; windowStart: number }>();

  // Código obrigatório para criar uma nova conta admin (Mover para secret environment se possível)
  private readonly codigoVerificacaoAdmin = 'tpmc1208';

  // Usuário da conta admin padrão do sistema
  private readonly usuarioAdminPadrao = 'admin';

  // Conta administradora padrão do sistema
  private readonly adminPadrao: ContaAdmin = {
    nome: 'Administrador',
    sobrenome: 'Principal',
    idade: 18,
    cpf: '000.000.000-00',
    usuario: 'admin',
    senha: 'admin123',
    perfil: 'admin',
    fotoUrl: ''
  };

  private normalizarUsuario(usuario: string): string {
    return usuario.trim().toLowerCase();
  }

  private normalizarSenha(senha: string): string {
    return senha.trim();
  }

  private gravar(chave: string, valor: string): boolean {
    try {
      localStorage.setItem(chave, valor);
      return true;
    } catch {
      return false;
    }
  }

  private salvarUsuarioAtual(dados: UsuarioLogado): boolean {
    if (this.gravar('usuarioAtual', JSON.stringify(dados))) {
      return true;
    }
    try { localStorage.removeItem('appToast'); } catch {}
    return this.gravar('usuarioAtual', JSON.stringify({ ...dados, fotoUrl: '' }));
  }

  private isRateLimited(userId: string): boolean {
    const agora = Date.now();
    const registro = this.loginAttempts.get(userId) || { count: 0, windowStart: agora };

    if (agora - registro.windowStart > 60000) {
      registro.count = 1;
      registro.windowStart = agora;
    } else {
      registro.count++;
    }

    this.loginAttempts.set(userId, registro);
    return registro.count > 5;
  }

  login(usuario: string, senha: string): boolean {
    const usuarioDigitado = this.normalizarUsuario(usuario);
    if (this.isRateLimited(usuarioDigitado)) return false;

    const senhaDigitada = this.normalizarSenha(senha);
    if (!usuarioDigitado || !senhaDigitada) return false;

    const administradores = this.listarAdministradores();
    const usuarioEncontrado = administradores.find(
      item =>
        this.normalizarUsuario(item.usuario) === usuarioDigitado &&
        this.normalizarSenha(item.senha) === senhaDigitada
    );

    if (!usuarioEncontrado) return false;

    const dadosUsuario: UsuarioLogado = {
      nome: usuarioEncontrado.nome,
      sobrenome: usuarioEncontrado.sobrenome,
      idade: usuarioEncontrado.idade,
      cpf: usuarioEncontrado.cpf,
      usuario: usuarioEncontrado.usuario,
      perfil: usuarioEncontrado.perfil,
      fotoUrl: usuarioEncontrado.fotoUrl || ''
    };

    if (!this.salvarUsuarioAtual(dadosUsuario)) return false;
    this.gravar('logado', 'true');
    this.loginAttempts.delete(usuarioDigitado);
    return true;
  }

  entrarComoVisitante() {
    const dadosUsuario: UsuarioLogado = {
      nome: 'Visitante',
      sobrenome: '',
      idade: 0,
      cpf: '',
      usuario: 'visitante',
      perfil: 'visitante',
      fotoUrl: ''
    };
    this.salvarUsuarioAtual(dadosUsuario);
    this.gravar('logado', 'true');
  }

  criarContaAdmin(
    nome: string, sobrenome: string, idade: number, cpf: string,
    usuario: string, senha: string, codigoVerificacao: string, fotoUrl: string
  ): { sucesso: boolean; mensagem: string } {
    if (codigoVerificacao !== this.codigoVerificacaoAdmin) return { sucesso: false, mensagem: 'Código inválido.' };
    if (!nome.trim() || !sobrenome.trim() || idade < 18 || !cpf.trim() || !usuario.trim()) return { sucesso: false, mensagem: 'Dados incompletos.' };
    if (this.normalizarSenha(senha).length < 6) return { sucesso: false, mensagem: 'Senha muito curta.' };

    const administradores = this.listarAdministradores();
    if (administradores.some(item => this.normalizarUsuario(item.usuario) === this.normalizarUsuario(usuario))) return { sucesso: false, mensagem: 'Usuário já existe.' };
    if (administradores.some(item => item.cpf === cpf)) return { sucesso: false, mensagem: 'CPF já cadastrado.' };

    const novaConta: ContaAdmin = {
      nome: nome.trim(), sobrenome: sobrenome.trim(), idade, cpf: cpf.trim(),
      usuario: usuario.trim(), senha: this.normalizarSenha(senha), perfil: 'admin', fotoUrl
    };
    administradores.push(novaConta);
    localStorage.setItem('contasAdmin', JSON.stringify(administradores));
    return { sucesso: true, mensagem: 'Conta criada com sucesso.' };
  }

  atualizarContaAdminAtual(dadosAtualizados: AtualizarContaAdmin): { sucesso: boolean; mensagem: string } {
    const usuarioAtual = this.usuarioAtual();
    if (!usuarioAtual || usuarioAtual.perfil !== 'admin' || usuarioAtual.usuario === this.usuarioAdminPadrao) return { sucesso: false, mensagem: 'Acesso negado ou conta protegida.' };

    const administradores = this.listarAdministradores();
    const indice = administradores.findIndex(c => c.usuario === usuarioAtual.usuario);
    if (indice === -1) return { sucesso: false, mensagem: 'Erro ao encontrar conta.' };

    if (this.normalizarSenha(dadosAtualizados.senha).length < 6) return { sucesso: false, mensagem: 'Senha muito curta.' };

    administradores[indice] = {
      ...administradores[indice],
      nome: dadosAtualizados.nome.trim(),
      sobrenome: dadosAtualizados.sobrenome.trim(),
      idade: dadosAtualizados.idade,
      cpf: dadosAtualizados.cpf.trim(),
      usuario: dadosAtualizados.usuario.trim(),
      senha: this.normalizarSenha(dadosAtualizados.senha),
      fotoUrl: dadosAtualizados.fotoUrl
    };

    if (!this.gravar('contasAdmin', JSON.stringify(administradores))) return { sucesso: false, mensagem: 'Erro de armazenamento.' };
    this.salvarUsuarioAtual({ ...usuarioAtual, ...dadosAtualizados });
    return { sucesso: true, mensagem: 'Atualizado com sucesso.' };
  }

  senhaContaAdminAtual(): string {
    const usuarioAtual = this.usuarioAtual();
    if (!usuarioAtual) return '';
    return this.listarAdministradores().find(c => c.usuario === usuarioAtual.usuario)?.senha ?? '';
  }

  podeEditarContaAtual(): boolean {
    const u = this.usuarioAtual();
    return !!(u && u.perfil === 'admin' && u.usuario !== this.usuarioAdminPadrao);
  }

  listarAdministradores(): ContaAdmin[] {
    const salvo = localStorage.getItem('contasAdmin');
    const contas = salvo ? (JSON.parse(salvo) as ContaAdmin[]) : [this.adminPadrao];
    if (!contas.some(c => c.usuario === this.adminPadrao.usuario)) contas.unshift(this.adminPadrao);
    return contas;
  }

  logout() {
    localStorage.removeItem('logado');
    localStorage.removeItem('usuarioAtual');
  }

  estaLogado(): boolean { return localStorage.getItem('logado') === 'true'; }
  usuarioAtual(): UsuarioLogado | null {
    const s = localStorage.getItem('usuarioAtual');
    return s ? (JSON.parse(s) as UsuarioLogado) : null;
  }
  ehAdmin(): boolean { return this.usuarioAtual()?.perfil === 'admin'; }
  ehVisitante(): boolean { return this.usuarioAtual()?.perfil === 'visitante'; }
  podeAlterar(): boolean { return this.ehAdmin(); }
  nomeUsuario(): string { return this.usuarioAtual()?.nome ?? 'Visitante'; }
  fotoUsuario(): string { return this.usuarioAtual()?.fotoUrl ?? ''; }
  nomeCompletoUsuario(): string { const u = this.usuarioAtual(); return u ? `${u.nome} ${u.sobrenome}`.trim() : 'Visitante'; }
  idadeUsuario(): string { const u = this.usuarioAtual(); return u && u.idade ? `${u.idade} anos` : '—'; }
  cpfMascarado(): string { 
    const u = this.usuarioAtual(); 
    if (!u || !u.cpf) return '—';
    const n = u.cpf.replace(/\D/g, '');
    return n.length === 11 ? `${n.slice(0, 3)}.***.***-${n.slice(9, 11)}` : 'CPF cadastrado';
  }
  perfilUsuario(): string { return this.ehAdmin() ? 'Administrador' : 'Visitante'; }
  verificarUsuarioParaRecuperacao(usuario: string): boolean {
    return this.listarAdministradores().some(i => this.normalizarUsuario(i.usuario) === this.normalizarUsuario(usuario));
  }
  redefinirSenha(usuario: string, novaSenha: string): { sucesso: boolean; mensagem: string } {
    if (this.normalizarUsuario(usuario) === this.normalizarUsuario(this.usuarioAdminPadrao)) return { sucesso: false, mensagem: 'Protegido.' };
    const administradores = this.listarAdministradores();
    const indice = administradores.findIndex(i => this.normalizarUsuario(i.usuario) === this.normalizarUsuario(usuario));
    if (indice === -1) return { sucesso: false, mensagem: 'Não encontrado.' };
    if (this.normalizarSenha(novaSenha).length < 6) return { sucesso: false, mensagem: 'Senha curta.' };
    administradores[indice].senha = this.normalizarSenha(novaSenha);
    localStorage.setItem('contasAdmin', JSON.stringify(administradores));
    return { sucesso: true, mensagem: 'Redefinido.' };
  }
}
