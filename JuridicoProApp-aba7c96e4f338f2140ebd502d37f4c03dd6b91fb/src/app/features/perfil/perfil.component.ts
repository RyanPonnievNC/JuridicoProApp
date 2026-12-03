// Importa Component para criar o componente Perfil
import { Component, OnInit } from '@angular/core';

// Importa CommonModule para usar recursos básicos do Angular
import { CommonModule } from '@angular/common';

// Importa FormsModule para usar ngModel no formulário de edição
import { FormsModule } from '@angular/forms';

// Importa Router para permitir navegação entre páginas
import { Router } from '@angular/router';

// Importa o serviço de autenticação
import { AuthService } from '../../core/services/auth.service';

// Define o componente Perfil
@Component({
  selector: 'app-perfil',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule
  ],
  templateUrl: './perfil.component.html',
  styleUrl: './perfil.component.scss'
})
export class PerfilComponent implements OnInit {

  // Controla se está editando
  modoEdicao = false;

  // Mensagem de erro
  mensagemErro = '';

  // Mensagem de sucesso
  mensagemSucesso = '';

  // Nome em edição
  editarNome = '';

  // Sobrenome em edição
  editarSobrenome = '';

  // Idade em edição
  editarIdade: number | null = null;

  // CPF em edição
  editarCpf = '';

  // Usuário em edição
  editarUsuario = '';

  // Senha em edição
  editarSenha = '';

  // Foto em edição
  editarFotoUrl = '';

  // Controla se a senha da edição aparece ou fica escondida
  mostrarSenhaEdicao = false;

  // Limite estrito de tamanho de arquivo (2 MB)
  private readonly MAX_FILE_SIZE = 2 * 1024 * 1024;

  // Tipos de arquivo permitidos (apenas imagens comuns)
  private readonly ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  // Injeta Router e AuthService
  constructor(
    private router: Router,
    public authService: AuthService
  ) {}

  // Executa quando abre a página
  ngOnInit() {
    this.preencherFormularioEdicao();
  }

  // Preenche formulário com dados atuais
  preencherFormularioEdicao() {
    const usuario = this.authService.usuarioAtual();

    if (!usuario) {
      return;
    }

    this.editarNome = usuario.nome;
    this.editarSobrenome = usuario.sobrenome;
    this.editarIdade = usuario.idade;
    this.editarCpf = usuario.cpf;
    this.editarUsuario = usuario.usuario;
    this.editarSenha = this.authService.senhaContaAdminAtual();
    this.editarFotoUrl = usuario.fotoUrl || '';
  }

  // Abre edição
  abrirEdicao() {
    this.mensagemErro = '';
    this.mensagemSucesso = '';
    this.mostrarSenhaEdicao = false;
    this.preencherFormularioEdicao();
    this.modoEdicao = true;
  }

  // Cancela edição
  cancelarEdicao() {
    this.modoEdicao = false;
    this.mensagemErro = '';
    this.mensagemSucesso = '';
    this.mostrarSenhaEdicao = false;
    this.preencherFormularioEdicao();
  }

  // Alterna senha da edição
  alternarSenhaEdicao() {
    this.mostrarSenhaEdicao = !this.mostrarSenhaEdicao;
  }

  // Seleciona foto na edição com validação estrita
  selecionarFotoEdicao(event: Event) {
    const input = event.target as HTMLInputElement;

    if (!input.files || input.files.length === 0) {
      return;
    }

    const arquivo = input.files[0];

    // Validação estrita de tipo de arquivo (MIME Type)
    if (!this.ALLOWED_TYPES.includes(arquivo.type)) {
      this.mensagemErro = 'Tipo de arquivo não permitido. Selecione apenas imagens JPG, PNG ou WEBP.';
      return;
    }

    // Limite estrito de tamanho do arquivo
    if (arquivo.size > this.MAX_FILE_SIZE) {
      this.mensagemErro = 'O arquivo é muito grande. O limite máximo é de 2 MB.';
      return;
    }

    const leitor = new FileReader();

    leitor.onload = () => {
      this.reduzirFoto(String(leitor.result))
        .then(foto => {
          this.editarFotoUrl = foto;
          this.mensagemErro = '';
        })
        .catch(() => {
          this.mensagemErro = 'Não foi possível processar essa imagem.';
        });
    };

    leitor.onerror = () => {
      this.mensagemErro = 'Erro ao ler o arquivo de imagem.';
    };

    leitor.readAsDataURL(arquivo);
  }

  // Reduz a foto para no máximo 256px (JPEG) para caber no armazenamento do navegador
  private reduzirFoto(origem: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const imagem = new Image();

      imagem.onload = () => {
        const lado = 256;
        const escala = Math.min(1, lado / Math.max(imagem.width, imagem.height));
        const largura = Math.max(1, Math.round(imagem.width * escala));
        const altura = Math.max(1, Math.round(imagem.height * escala));

        const canvas = document.createElement('canvas');
        canvas.width = largura;
        canvas.height = altura;

        const contexto = canvas.getContext('2d');

        if (!contexto) {
          reject(new Error('canvas indisponível'));
          return;
        }

        contexto.fillStyle = '#ffffff';
        contexto.fillRect(0, 0, largura, altura);
        contexto.drawImage(imagem, 0, 0, largura, altura);

        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };

      imagem.onerror = () => reject(new Error('imagem inválida'));
      imagem.src = origem;
    });
  }

  // Remove foto da edição
  removerFotoEdicao() {
    this.editarFotoUrl = '';
  }

  // Salva edição
  salvarEdicao() {
    this.mensagemErro = '';
    this.mensagemSucesso = '';

    const resultado = this.authService.atualizarContaAdminAtual({
      nome: this.editarNome,
      sobrenome: this.editarSobrenome,
      idade: Number(this.editarIdade),
      cpf: this.editarCpf,
      usuario: this.editarUsuario,
      senha: this.editarSenha,
      fotoUrl: this.editarFotoUrl
    });

    if (!resultado.sucesso) {
      this.mensagemErro = resultado.mensagem;
      return;
    }

    this.mensagemSucesso = resultado.mensagem;
    this.modoEdicao = false;
    this.mostrarSenhaEdicao = false;
    this.preencherFormularioEdicao();
  }

  // Sai da conta
  sair() {
    this.authService.logout();
    this.router.navigate(['/login']);
  }

}
