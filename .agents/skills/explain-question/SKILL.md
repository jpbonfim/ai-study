---
name: explain-question
description: >-
  Extrai questões de provas e listas, explicando a teoria antes da resolução em MDX/KaTeX.
---

# Skill: Resolução Pedagógica de Questões e Extração (`explain-question`)

## 1. Prompt Fundamental

Siga o seguinte princípio metodológico para toda questão:

> **"Para cada questão que você resolver primeiro explique detalhadamente a teoria necessária para resolver a questão, e então resolva a questão passo a passo."**

> **Nota:** Mantenha a teoria geral e conceitual, separada dos cálculos específicos da questão para promover o estudo ativo.

## 2. Formato MDX de Saída

No corpo de cada arquivo de questão (`archive/<materia>/questoes/<slug>.mdx`), utilize sempre os componentes `<Theory>` e `<Resolution>`:

```mdx
<Theory>

### Fundamentação Teórica Necessária

#### 1. Conceito Central
Definições teóricas gerais, fórmulas KaTeX $...$ e $$...$$

#### 2. Teoremas e Condições
Propriedades e condições de contorno necessárias.

</Theory>

<Resolution>

### Resolução Passo a Passo

#### 1. Análise dos Dados
Identificação dos dados fornecidos no enunciado.

#### 2. Desenvolvimento Algébrico
Demonstrações e contas passo a passo.

#### 3. Conclusão e Gabarito
Identificação da alternativa correta ou resultado analítico final.

</Resolution>
```

> **Nota:** Não importe `<Theory>` ou `<Resolution>` dentro do arquivo MDX.

## 3. Schemas de Frontmatter

### 3.1 Questões de Múltipla Escolha (`type: "multipla_escolha"`)

```yaml
---
materia: "<materia>"
tags:
  - "teste-1"
id: "teste-1-2024-q1"
title: "Amostragem com Aliasing e Reconstrução"
exam: "Teste 1"
year: 2024
topic: "Amostragem e Aliasing"
topicSlug: "cap-2-amostragem"
difficulty: "Médio"
type: "multipla_escolha"
statement: "No sistema da Figura 1, suponha que $x_c(t) = 2\\cos(30\\pi t)$..."
images:                 # figuras salvas na mesma pasta archive/<materia>/questoes/
  - src: "./teste-1-2024-q1-sistema.png"
    caption: "Figura 1: sistema de amostragem e reconstrução" # sem caption, o app exibe "Diagrama esquemático oficial da questão"
options:
  - label: "A"
    text: "$2\\cos(30\\pi t)$"
  - label: "B"
    text: "$2\\cos(40\\pi t)$"
correctOption: "B"
---
```

### 3.2 Questões Dissertativas Abertas (`type: "discursiva"`)

```yaml
---
materia: "<materia>"
tags:
  - "teste-2"
id: "teste-2-2024-q2"
title: "Função de Transferência, Região de Convergência e Resposta ao Impulso"
exam: "Teste 2"
year: 2024
topic: "Transformada Z e Estabilidade"
topicSlug: "cap-3-slits-convolucao"
difficulty: "Médio"
type: "discursiva"
statement: "Considere um sistema SLIT causal dado pela equação de diferenças... Obtenha: (a) H(z); (b) a ROC para estabilidade BIBO; (c) a resposta h[n]."
expectedAnswer: "H(z) = (1 + (1/3)z^-1)/(1 - (1/2)z^-1); ROC: |z| > 1/2; h[n] = (1/2)^n u[n] + (1/3)(1/2)^{n-1} u[n-1]"
---
```

## 4. Script Utilitário

`.agents/skills/explain-question/scripts/extract_question.py` é a única ferramenta para ler provas e extrair figuras; não crie scripts próprios. Requer `poppler-utils` e `Pillow`; se faltar algo, o script informa como instalar.

```bash
# Avaliação, ano e questões detectadas (heurística: confirme sempre no PDF); --json para saída estruturada
python3 .agents/skills/explain-question/scripts/extract_question.py inspect <arquivo.pdf>

# Texto completo, com marcador de página
python3 .agents/skills/explain-question/scripts/extract_question.py text <arquivo.pdf> --pages 1-2

# Prévia com grade de porcentagem, gravada em pasta temporária FORA do repositório
python3 .agents/skills/explain-question/scripts/extract_question.py preview <arquivo.pdf> --pages 1 --dpi 200

# Recorte de figura: --box ESQUERDA,TOPO,DIREITA,BASE em % da página, lidos na prévia
python3 .agents/skills/explain-question/scripts/extract_question.py crop <arquivo.pdf> --page 1 --box 5,30,95,62 --output archive/<materia>/questoes/<id>-circuito.png

# Imagem raster embutida (sem --index lista as da página) e página inteira como figura
python3 .agents/skills/explain-question/scripts/extract_question.py extract-embedded <arquivo.pdf> --page 2 --index 0 --output archive/<materia>/questoes/<id>-grafico.png
python3 .agents/skills/explain-question/scripts/extract_question.py render-page <arquivo.pdf> --page 3 --output archive/<materia>/questoes/<id>-diagrama.png

# Esqueletos .mdx em archive/<materia>/questoes/ (--exam/--year quando não forem detectados)
python3 .agents/skills/explain-question/scripts/extract_question.py scaffold <arquivo.pdf> --materia <materia> --tag <tag>
```

**Antes de começar:** a matéria precisa de `archive/<materia>/materia.json` (`common-rules.md` §4); sem ele, os comandos que salvam figuras e o `scaffold` recusam o destino.

**Prévias:** vão para a pasta temporária do sistema; se as regras do seu ambiente indicam outra pasta para temporários, passe `--outdir`. Use `--dpi 200` para ler fórmulas.

**Sobre o `inspect` e o `scaffold`:**
- A detecção de questões e do tipo (múltipla escolha exige ao menos 4 alternativas consecutivas) é heurística; confira número, tipo e enunciado no PDF.
- Páginas digitalizadas não têm texto: o `inspect` as aponta e você as lê com `preview`.
- O `scaffold` é opcional: você pode escrever os arquivos diretamente no formato da seção 3. Se usá-lo, ele nunca sobrescreve arquivos e marca com `TODO-SCAFFOLD` tudo o que precisa ser preenchido: título, tópico, dificuldade, gabarito, teoria, resolução e o enunciado extraído (que deve ser revisado, com fórmulas em KaTeX). O `npm run validate:docs` rejeita qualquer marcador restante.

**Regras de Recorte de Figuras:**
- **Preserve Fórmulas:** Use uma caixa folgada, que englobe as equações definidoras acima da figura, limites e contexto matemático associado; o script apara o branco que sobrar.
- **Legendas:** Inclua a legenda original na base ("Figura X: ...") e descreva cada figura no `caption` de `images` (seção 3).
- **Destino e nome (impostos pelo script):** apenas em `archive/<materia>/questoes/`, kebab-case `.png` com o id da questão como prefixo; nada é sobrescrito sem `--force`.
- Abra a imagem gerada e confira o recorte antes de referenciá-la.

## 5. Diretrizes de Redação

### Na Seção `<Theory>`:
- Detalhe todos os teoremas e fórmulas que serão empregados.
- Explique o porquê de cada conceito físico/matemático.
- Use KaTeX para fórmulas destacadas (`$$...$$`) e inline (`$...$`).
- Invoque a skill `block-diagram-generator` (`<BlockDiagram />`) para diagramas de blocos.
- Nunca substitua os valores numéricos específicos da questão na teoria.

**Checklist de Qualidade `<Theory>`:**
- [ ] Todos os teoremas e fórmulas que serão usados na resolução estão explicitados?
- [ ] Cada variável está definida?
- [ ] Nenhum valor numérico específico da questão aparece?
- [ ] O estudante conseguiria resolver a questão sozinho após ler apenas esta teoria?

### Na Seção `<Resolution>`:
- Inicie identificando formalmente os dados e variáveis do enunciado.
- **Gabarito oficial:** quando houver, sua resolução deve chegar a ele. Se não chegar, presuma primeiro que o erro é seu: releia o enunciado e as figuras como imagem (`preview --dpi 200`), conferindo o que cada grandeza representa. Só trate o gabarito como errado se uma conta mostrar o erro (ex.: um dado do enunciado diferente do usado na resolução oficial). Nesse caso, resolva com o valor correto, mostre em uma frase onde está a diferença e relate ao usuário. Nunca apresente como divergência uma questão de interpretação.
- Escreva para o estudante: nada de notas sobre o processo de produção ("este estudo", "a conta deste resumo"); dúvidas e divergências vão para o relato ao usuário.
- Apresente todas as passagens matemáticas intermediárias (sem saltos abruptos).
- **Múltipla escolha ou dissertativa:** itens rotulados (a), (b), (c)... que pedem algo ("Calcule", "Determine") são itens de uma questão dissertativa, não alternativas, mesmo que o `inspect` os classifique de outro jeito.
- **Múltipla escolha:** Analise por que a correta é verdadeira e por que as distratoras mais atraentes são falsas. Conclua obrigatoriamente com: `Portanto, a alternativa correta é a **(X)**.`
- **Dissertativa:** Estruture em itens `#### Item (a)`, `#### Item (b)`, destacando a resposta final de forma clara e inequívoca.

## 6. Referência a Regras Comuns

> Leia e siga `.agents/skills/_shared/references/common-rules.md` para regras de KaTeX, destino de arquivos e higiene.
