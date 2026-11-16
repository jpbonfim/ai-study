# Regras Comuns a Todas as Skills

Referência obrigatória para todas as skills. Estas regras se aplicam a toda geração de conteúdo MDX.

---

## 1. Destino de Arquivos

| Tipo de arquivo | Destino | Referência no MDX |
|---|---|---|
| Metadados da matéria | `archive/<materia>/materia.json` | — |
| Questões resolvidas (.mdx) | `archive/<materia>/questoes/` | — |
| Imagens de questões (.png) | `archive/<materia>/questoes/` | `image: "./<nome>.png"` |
| Resumos teóricos (.mdx) | `archive/<materia>/resumos/` | — |
| Resumos de matéria (.mdx) | `archive/<materia>/resumos/materia/` | — |
| Imagens de resumos (.png) | mesmo diretório do .mdx | `![Descrição](./<nome>.png)` |

- Imagens são referenciadas sempre por caminho relativo `./<nome>`, na mesma pasta do documento. Outros caminhos não são servidos pelo app.
- Nomes de imagem em kebab-case, com prefixo que identifica o dono: `chNN-` para capítulos de resumo, o id da questão para questões (ex.: `teste-1-2024-q3-circuito.png`). Todos os capítulos de uma matéria compartilham a mesma pasta, então o prefixo evita colisões.

**Proibições absolutas:**
- Nunca salve imagens no código do app (`apps/`, `packages/`).
- Nunca crie arquivos na raiz do projeto (`.`).

---

## 2. Higiene de Workspace

1. Use exclusivamente os scripts oficiais em `.agents/skills/*/scripts/`.
2. Arquivos intermediários (prévias de página, rascunhos, JSON de extração) vão para um diretório temporário fora do repositório, nunca para `archive/`.
3. Se criar qualquer arquivo temporário, delete-o com `rm` antes de finalizar.
4. Ao concluir, rode o validador (§5): ele aponta imagens não referenciadas, que são sobras a apagar. Apenas os arquivos finais devem existir.

---

## 3. KaTeX no MDX

### Sintaxe básica
- Inline: `$...$` (numa única linha)
- Display: `$$...$$`, com o `$$` de abertura e o de fechamento em linhas próprias e linha em branco antes e depois do bloco
- Cifrão literal no texto: `\$`

### Alinhamento multi-linha
```latex
$$
\begin{aligned}
  x &= a + b \\
  y &= c + d
\end{aligned}
$$
```

### Armadilhas comuns e como evitar

| Problema | Errado | Correto |
|---|---|---|
| Texto em fórmulas | `$R_{total}$` | `$R_{\text{total}}$` |
| Acentos em fórmulas | `$V_{saída}$` | `$V_{\text{saída}}$` |
| Quebra de linha no display math | Sem `\\` ao final | Sempre usar `\\` entre linhas no `aligned` |
| Display math colado no texto | `texto$$x=1$$texto` | Linha em branco antes e depois de `$$` |
| Subscrito com múltiplos caracteres | `$x_ab$` | `$x_{ab}$` |
| Fração sem grupo | `$1/2x$` (ambíguo) | `$\frac{1}{2}x$` |
| Módulo vs. norma | `$\lVert x \rVert$` para valor absoluto | `$\lvert x \rvert$` (ou `$|x|$`) para módulo; `\lVert \rVert` só para norma |

A matemática é processada antes do Markdown, então `|`, `_` e `*` dentro de `$...$` não quebram tabelas nem formatação.

### Boas práticas
- Use `\text{}` para unidades e rótulos dentro de math: `$f_s = 1000\;\text{Hz}$`
- Escape backslashes duplos em strings YAML do frontmatter: `"$2\\cos(30\\pi t)$"`
- No corpo do documento, `\\` dentro de display math funciona normalmente (não precisa de escape extra)

---

## 4. Frontmatter Obrigatório

### Matéria (`archive/<materia>/materia.json`)

Sem este arquivo a matéria não aparece no app. Crie-o ao iniciar uma matéria nova e atualize `topics` ao adicionar capítulos. `slug`, `name`, `description` e `status` são obrigatórios; omita `code`, `institution` e `period` quando não forem conhecidos, em vez de inventá-los.

```json
{
  "slug": "<materia>",
  "name": "<Nome da Disciplina>",
  "code": "<código, ex.: PTC3313>",
  "institution": "<instituição>",
  "period": "<período ou avaliação>",
  "description": "<uma frase com o conteúdo da disciplina>",
  "status": "active",
  "topics": ["<tópico do capítulo 1>", "<tópico do capítulo 2>"]
}
```

### Questões (`archive/<materia>/questoes/*.mdx`)
```yaml
---
materia: "<slug>"           # obrigatório
tags: ["<tag>"]             # obrigatório (ex: teste-1, p1)
id: "<slug-unico>"         # obrigatório (ex: teste-1-2024-q1)
title: "<titulo>"           # obrigatório
exam: "<nome-da-prova>"    # obrigatório
year: <ano>                 # obrigatório (inteiro)
topic: "<topico>"           # obrigatório
topicSlug: "<slug-topico>"  # obrigatório
difficulty: "Fácil|Médio|Difícil"  # obrigatório
type: "multipla_escolha|discursiva"  # obrigatório
statement: "<enunciado>"    # obrigatório (com KaTeX escapado)
# Para multipla_escolha:
options:
  - label: "A"
    text: "<texto-com-KaTeX>"
correctOption: "A"
# Para discursiva:
expectedAnswer: "<resposta>"  # opcional
# Imagens:
images:                       # opcional; sem caption, o app exibe "Diagrama esquemático oficial da questão"
  - src: "./<id>-<figura>.png"
    caption: "<descrição da figura>"
---
```

### Resumos teóricos (estudo por questões)
```yaml
---
materia: "<slug>"
tags: ["<tag>"]
title: "<titulo>"
topic: "<topico>"
chapter: <numero>            # inteiro
order: <numero>              # inteiro
description: "<descricao>"
relatedQuestions: ["<id-1>", "<id-2>"]  # opcional
sections:                    # opcional
  - id: "<anchor-id>"
    title: "<titulo-secao>"
---
```

### Resumos de matéria (tipo "materia")
```yaml
---
materia: "<slug>"
type: "materia"              # obrigatório para resumos de matéria
tags: ["<tag>"]
title: "<titulo>"
topic: "<topico>"
chapter: <numero>
order: <numero>
description: "<descricao>"
sections:
  - id: "<anchor-id>"
    title: "<titulo-secao>"
---
```

Em capítulos, cada entrada de `sections` precisa de uma âncora `<div id="<anchor-id>"></div>` logo antes do título `##` correspondente; é ela que o sumário do app usa.

---

## 5. Validação

Após gerar ou alterar documentos, rode:

```bash
npm run validate:docs -- archive/<materia>   # ou arquivos específicos; sem argumentos, o acervo inteiro
```

O validador usa o mesmo parser, schema de frontmatter e renderizador KaTeX do app (inclui tudo o que o `npm run validate:archive` checa). Ele aponta, com o número da linha:

- **Erros** (corrija sempre): frontmatter inválido, `materia.json` ausente, `tags` ausente (o app assumiria `teste-1`), fórmula que o KaTeX não renderiza, `$` sem par, seção sem âncora, `<QuestionCard>` ou `relatedQuestions` com id inexistente, imagem ausente ou fora de `./`, `<Theory>`/`<Resolution>` ausentes em questões, marcadores `TODO-SCAFFOLD` não preenchidos, blocos `<Derivation>` abertos, aninhados ou com a tag fora de linha própria.
- **Avisos** (corrija nos arquivos que você criou): acentos fora de `\text{}`, imagem sem descrição, pesada ou com nome fora do padrão, `order` repetido, imagens não referenciadas.

---

## 6. Diretriz de Qualidade para Texto Teórico

A diretriz de escrita de cada skill está na seção 2 do respectivo `SKILL.md`, que é a fonte única do texto:

- Cadernos teóricos de provas: `question-study-generator/SKILL.md` §2.
- Resumos de matéria a partir de slides e livros: `summary-study-generator/SKILL.md` §2.

### Desdobramento Operacional dos 6 Pilares

| Pilar | Faça | Nunca faça |
|---|---|---|
| **Auto-contido** | Ensine do zero, defina cada variável e termo | Presumir conhecimento prévio |
| **Direto e rigoroso** | Frases claras + termos formais corretos | Linguagem empolada OU imprecisa |
| **Resultados práticos** | Equação pronta, tabelas, condições de contorno | Demonstrações longas no texto principal (no resumo de matéria vão em `<Derivation>`; no caderno de provas são omitidas) |
| **Ordem lógica** | Pré-requisitos antes de tópicos que dependem deles | Tópicos avançados antes dos fundamentos |
| **Sem introduções clichê** | Comece direto na definição do primeiro conceito | "Neste capítulo veremos a importância..." |
| **Detalhado, sem prolixidade** | Aprofunde cada tópico; textos longos são bem-vindos quando cada frase acrescenta algo | Resumos telegráficos superficiais; repetir a mesma ideia, frases de enchimento, recapitulações |
