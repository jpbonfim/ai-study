---
name: summary-study-generator
description: >-
  Gera cadernos teóricos completos e aprofundados a partir de materiais didáticos da disciplina, extraindo diagramas com utilitário oficial e estruturando resumos contínuos em MDX/KaTeX.
---

# Skill: summary-study-generator

> Leia e siga `.agents/skills/_shared/references/common-rules.md` para regras de KaTeX, destino de arquivos, diretrizes de redação, higiene de workspace e pilares de criação de material.

## 1. Regra de Tags (Obrigatória)

Ao gerar resumos a partir de materiais:
1. Verifique se o usuário forneceu explicitamente o nome da tag (ex: `teste-1`, `teste-2`, `p1`, `prova-2`).
2. Se não forneceu, PARE OBRIGATORIAMENTE e pergunte:
   *"Por favor, informe o nome da tag ou avaliação para este resumo (por exemplo: `teste-1`, `teste-2`, `p1` ou `prova-2`)."*
3. Nunca gere arquivos `.mdx` sem a tag de destino definida.
4. Atribua a tag recebida no campo `tags: ["<tag>"]` do frontmatter.

## 2. Diretriz de Escrita do Resumo Teórico

Ao redigir os capítulos teóricos a partir dos materiais didáticos, siga rigorosamente esta diretriz:

> **"Faça uma explicação teórica completa que abranja todo o conteúdo abordado pelo material. O conteúdo deve ser o suficiente para aprender toda a matéria, não presuma que o leitor já sabe partes do conteúdo.**
>
> **A explicação deve ser direta ao ponto e de fácil entendimento, use linguagem simples e precisa (mantenha as explicações e termos corretos, não faça simplificações que prejudiquem a precisão do conteúdo).**
>
> **Pule demonstrações, foque em resultados práticos.**
>
> **Organize a estrutura do texto de forma lógica e sequencial, os assuntos que se estudam antes devem ser explicados antes.**
>
> **Não perca tempo com introduções, vá direto para a teoria.**
>
> **Faça um texto detalhado explicando todos os tópicos, não tenha medo de textos longos, o importante é passar todos os conteúdos de maneira compreensível! (Entretanto, não seja prolixo!)"**

## 3. Workflow

Execute as etapas em ordem. Nenhuma etapa cria arquivos fora de `archive/<materia>/`.

### 3.1 Levantamento do acervo

1. Confirme a tag (seção 1).
2. Defina o slug da matéria (a pasta `archive/<materia>/`). Se `archive/<materia>/materia.json` não existir, crie-o (formato em `common-rules.md` §4). Sem ele, a matéria não aparece no app.
3. Leia o frontmatter dos capítulos que já existem em `archive/<materia>/resumos/materia/` (`chapter`, `order`, `tags`, `title`, `sections`) e use-o para:
   - continuar a numeração (`chapter`, `order` e prefixo `NN-` do arquivo) em vez de recomeçar do 1;
   - não duplicar tópicos já cobertos;
   - manter a notação adotada nos capítulos anteriores.
4. Nunca sobrescreva um capítulo existente sem pedido explícito. Se o material novo se sobrepõe a um capítulo existente, pergunte ao usuário se deve atualizá-lo ou criar outro.

### 3.2 Leitura integral do material

1. Mapeie os PDFs com `inspect` (aceita pastas). A primeira linha de cada página serve só de índice: nunca escreva a partir dela.
2. Leia o texto completo com `text`, por intervalos de páginas em materiais longos.
3. O `pdftotext` desmonta fórmulas, tabelas e diagramas. Em toda página com equações, tabelas ou figuras, veja a página como imagem (`preview`, ou a leitura de PDF/imagens do seu ambiente) antes de transcrever qualquer fórmula.
4. Leia diretamente os materiais que não são PDF (`.ipynb`, `.odt`, `.md`). Notebooks costumam trazer exemplos e código que pertencem ao resumo.

### 3.3 Plano dos capítulos

Antes de escrever, monte um plano nas suas notas de trabalho (não em arquivo do repositório):

- **Divisão:** um `.mdx` por tópico coeso (em geral, uma aula ou um PDF). Divida capítulos que passariam de ~10 seções e junte PDFs curtos do mesmo tópico.
- **Ordem:** pré-requisitos primeiro. A ordem dos slides é ponto de partida, não obrigação.
- **Seções:** para cada seção, os tópicos e as páginas de origem (`arquivo.pdf`, p. 3–7).
- **Cobertura:** toda página com conteúdo fica associada a uma seção. Páginas deixadas de fora (capa, sumário, referências, avisos administrativos) entram numa lista com o motivo.
- **Figuras:** página, região e nome de cada figura a extrair, aplicando o critério da seção 5.

### 3.4 Figuras

Extraia só as figuras do plano, com o script da seção 4. Abra cada imagem gerada e confira o recorte (nada cortado, nada sobrando) antes de referenciá-la.

### 3.5 Redação

Escreva cada capítulo seguindo a diretriz da seção 2 e o formato da seção 6. Práticas que concretizam a diretriz:

- Defina cada símbolo na primeira vez que ele aparece, com a unidade quando houver.
- Acompanhe toda fórmula destacada do significado dos termos e das condições em que ela vale.
- Explique em prosa o que cada resultado significa e quando usá-lo. Listas servem para enumerar, não para substituir a explicação.
- Use os exemplos numéricos e os casos do material para mostrar a aplicação dos resultados.
- Mantenha a notação do material de origem e a dos capítulos anteriores da mesma matéria.
- Diga cada coisa uma vez: sem frases de enchimento, sem recapitular ao fim das seções e sem conclusão genérica no fim do capítulo.
- Prefira os recursos do renderizador a imagens quando eles bastam: tabelas Markdown para comparações, `<BlockDiagram>` (skill `block-diagram-generator`) para diagramas de blocos, blocos ` ```mermaid ` para fluxogramas. Alertas (`> [!IMPORTANT]`, `> [!WARNING]`) destacam resultados-chave e armadilhas comuns; use-os com moderação.

### 3.6 Revisão

Releia cada capítulo comparando-o com o material antes de validar:

- [ ] Todo tópico do plano de cobertura aparece no texto?
- [ ] Cada fórmula confere com a fonte (sinais, índices, transpostas, constantes)?
- [ ] Algum termo é usado antes de ser definido?
- [ ] Sobrou introdução, demonstração, repetição ou recapitulação que possa sair?
- [ ] Toda figura referenciada é explicada no texto ao redor?

### 3.7 Validação e entrega

1. Rode `npx tsx .agents/skills/_shared/scripts/validate_docs.ts archive/<materia>`. Corrija todos os erros e os avisos dos arquivos que você criou.
2. Rode `npm run validate:archive`.
3. Higiene (`common-rules.md` §2): nenhuma sobra de extração (o validador lista imagens não referenciadas) e nenhum arquivo fora de `archive/<materia>/`.
4. Relate ao usuário: capítulos criados (arquivo e título), figuras extraídas, páginas do material não cobertas e por quê, e trechos ilegíveis ou duvidosos na fonte.

### 3.8 Materiais extensos (subagentes)

Se o ambiente oferece subagentes e o material tem vários arquivos ou mais de ~60 páginas, delegue a redação: um subagente por capítulo. Sem subagentes, execute o mesmo roteiro em sequência.

1. O agente principal executa 3.1 a 3.3. O plano fixa, para cada capítulo: arquivo (`NN-slug.mdx`), `chapter`/`order`, título, seções com fontes e páginas, figuras previstas e convenções de notação comuns.
2. Preencha os campos entre `< >` e envie o texto abaixo pela ferramenta de subagentes do seu ambiente:

   ```text
   Leia e siga .agents/skills/summary-study-generator/SKILL.md e as regras comuns que ela referencia.
   Execute apenas as etapas 3.2 e 3.4 a 3.6 para UM capítulo; o levantamento e o plano já foram feitos.

   Matéria: <materia>  |  Tag: <tag>
   Arquivo: archive/<materia>/resumos/materia/<NN-slug>.mdx  |  chapter: <N>  |  order: <N>
   Título: <título>
   Seções planejadas: <3.1 Título — caminho/do/arquivo.pdf, p. a-b; 3.2 ...>
   Figuras previstas (prefixo ch<NN>-): <nome — arquivo, página, o que mostra; ...>
   Notação comum: <convenções a manter>
   Pré-requisitos já explicados em outros capítulos (não repita): <tópicos>

   Restrições:
   - Crie apenas este capítulo e as figuras dele; não altere outros arquivos.
   - Antes de responder, rode npx tsx .agents/skills/_shared/scripts/validate_docs.ts <arquivo> e corrija os erros.

   Responda com: arquivo criado, figuras extraídas, páginas das fontes não cobertas e por quê,
   desvios do plano e dúvidas (trechos ilegíveis ou ambíguos na fonte).
   ```

3. Aguarde os resultados da forma que seu ambiente os entrega, sem consultar o estado dos subagentes em laço.
4. O agente principal revisa a consistência entre capítulos (notação, pré-requisitos, tópicos repetidos), executa 3.7 uma vez para a matéria inteira e faz o relato.

## 4. Script de Extração

`.agents/skills/summary-study-generator/scripts/extract_material_images.py` é a única ferramenta para ler PDFs e extrair figuras; não crie scripts próprios. Requer `poppler-utils` e `Pillow`; se faltar algo, o script informa como instalar.

```bash
# Mapa de páginas (aceita vários PDFs ou pastas): palavras, imagens embutidas e título de cada página
python3 .agents/skills/summary-study-generator/scripts/extract_material_images.py inspect material/<materia>/

# Texto completo, com marcador de página
python3 .agents/skills/summary-study-generator/scripts/extract_material_images.py text <arquivo.pdf> --pages 3-7

# Prévia com grade de porcentagem, gravada em pasta temporária FORA do repositório
python3 .agents/skills/summary-study-generator/scripts/extract_material_images.py preview <arquivo.pdf> --pages 5,9-10

# Recorte de figura vetorial: --box ESQUERDA,TOPO,DIREITA,BASE em % da página, lidos na prévia
python3 .agents/skills/summary-study-generator/scripts/extract_material_images.py crop <arquivo.pdf> --page 5 --box 8,20,92,75 --output archive/<materia>/resumos/materia/ch03-diagrama-filtro.png

# Imagem raster embutida: sem --index lista as imagens da página; com --index salva na resolução original
python3 .agents/skills/summary-study-generator/scripts/extract_material_images.py extract-embedded <arquivo.pdf> --page 7
python3 .agents/skills/summary-study-generator/scripts/extract_material_images.py extract-embedded <arquivo.pdf> --page 7 --index 0 --output archive/<materia>/resumos/materia/ch03-curva-aprendizado.png

# Página inteira como figura (margens brancas aparadas)
python3 .agents/skills/summary-study-generator/scripts/extract_material_images.py render-page <arquivo.pdf> --page 12 --output archive/<materia>/resumos/materia/ch03-tabela-comparativa.png
```

Como escolher o comando:

- **Imagem embutida** (aparece no `inspect` com ≥ ~500 px de largura): `extract-embedded`, que preserva a qualidade original.
- **Diagrama vetorial ou imagem embutida pequena:** `preview` para ler as coordenadas e então `crop`. Use uma caixa folgada, incluindo rótulos de eixos, legendas e fórmulas que definem a figura: o script apara o branco que sobrar.
- **A página inteira é a figura:** `render-page`.

Regras que o script impõe (e que explicam suas mensagens de erro):

- Destino apenas em `archive/<materia>/resumos/` de uma matéria existente.
- Nome em kebab-case `.png`, com prefixo do capítulo: `chNN-descricao.png`.
- Nada é sobrescrito sem `--force`; outro capítulo pode estar usando o arquivo.
- Imagens mais largas que 1600 px são reduzidas.
- Prévias ficam fora do repositório e nunca devem ser copiadas para `archive/`.

## 5. Critério de Relevância para Imagens

Extraia imagens apenas se forem essenciais para a compreensão do conteúdo.

* **O QUE EXTRAIR:** Diagramas esquemáticos de sistemas, circuitos elétricos/lógicos, gráficos de resposta em frequência, curvas características, espectros de sinais, desenhos de transdutores/sensores e tabelas gráficas inviáveis em texto.
* **O QUE NÃO EXTRAIR:** Slides puramente textuais, capas de apresentação, logotipos institucionais, fotos decorativas, ilustrações abstratas ou qualquer elemento não técnico.
* **O QUE RECRIAR EM VEZ DE EXTRAIR:** tabelas de texto (tabela Markdown), equações (KaTeX), diagramas de blocos (`<BlockDiagram>`) e fluxogramas simples (Mermaid).

## 6. Formato de Saída (Frontmatter e MDX)

Crie os resumos em `archive/<materia>/resumos/materia/NN-slug-do-topico.mdx`, com `NN` igual ao `chapter` em dois dígitos.

Convenções:

- `materia` é igual ao nome da pasta da matéria.
- `chapter` e `order` seguem a numeração existente (seção 3.1).
- `description` é uma frase com os tópicos do capítulo; aparece no card do capítulo.
- `sections` tem uma entrada por título `##`, com o mesmo texto e na mesma ordem. O `id` segue `sec-<capítulo>-<n>-<slug>` e é único no arquivo.
- Cada `##` é precedido pela âncora `<div id="<id>"></div>`; sem ela, o link do sumário não leva a lugar nenhum.
- Subtítulos `###` são livres e não entram em `sections`.
- O texto alternativo da imagem descreve o que a figura mostra.

```mdx
---
materia: "<materia>"
type: "materia"
tags:
  - "<tag>"
title: "Título do Capítulo"
topic: "Tópico Geral"
chapter: 3
order: 3
description: "Tópico A; tópico B; tópico C."
sections:
  - id: "sec-3-1-titulo-da-secao"
    title: "3.1 Título da Seção"
  - id: "sec-3-2-outra-secao"
    title: "3.2 Outra Seção"
---

<div id="sec-3-1-titulo-da-secao"></div>

## 3.1 Título da Seção

Texto com explicações teóricas diretas e KaTeX inline $x(t)$ ou em bloco:

$$
y[n] = \sum_{k=0}^{M} b_k\, x[n-k]
$$

![Diagrama em blocos do filtro FIR de ordem M](./ch03-diagrama-filtro-fir.png)

<div id="sec-3-2-outra-secao"></div>

## 3.2 Outra Seção

...
```
