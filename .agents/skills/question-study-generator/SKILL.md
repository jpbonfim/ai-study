---
name: question-study-generator
description: >-
  Gera cadernos teóricos completos e aprofundados baseados no conteúdo cobrado por provas e exames universitários, orquestrando subagentes para resolução de questões.
---

# Skill: Gerador de Cadernos Teóricos e Estudo por Questões (`question-study-generator`)

> Leia e siga `.agents/skills/_shared/references/common-rules.md` para regras de KaTeX, destino de arquivos, validação e higiene de workspace.

## 1. Regra de Tags (Obrigatória)

Todos os conteúdos e questões resolvidas são organizados por tags de avaliação (ex: `teste-1`, `p1`, `prova-2`).

> **ATENÇÃO:**
> 1. Verifique se o usuário forneceu explicitamente o nome da tag.
> 2. Se o usuário NÃO forneceu a tag, PARE e pergunte diretamente: *"Por favor, informe o nome da tag ou avaliação para este conteúdo (por exemplo: `teste-1`, `teste-2`, `p1` ou `prova-2`)."*
> 3. Nunca gere arquivos `.mdx` ou dispare subagentes sem que a tag esteja definida.
> 4. Adicione a tag definida no campo `tags: ["<tag>"]` do frontmatter de todos os arquivos gerados.

## 2. Diretriz de Escrita do Resumo Teórico

Ao redigir os cadernos teóricos, siga rigorosamente esta diretriz:

> **"Faça uma explicação teórica completa que aborde todo o conteúdo cobrado pelas provas. O conteúdo deve ser o suficiente para resolver todas as questões das provas sem conhecimento prévio dos tópicos abordados.**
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

Siga rigorosamente estes passos ao usar a skill:
1. **Pedir tag:** Confirme com o usuário a tag de avaliação antes de iniciar.
2. **Levantar o acervo:** Garanta que `archive/<materia>/materia.json` existe antes de qualquer outro passo (formato em `common-rules.md` §4); os comandos que salvam figuras recusam matérias sem ele. Liste as questões já existentes em `archive/<materia>/questoes/` (pelo `id`) para não resolver de novo a mesma prova, e os cadernos em `archive/<materia>/resumos/` para continuar a numeração (`chapter`/`order`) e não duplicar tópicos.
3. **Inspecionar PDF:** Inspecione os materiais de origem para mapear o volume de questões.
4. **Resolver as questões:** Delegue a resolução a subagentes conforme a seção 4 (ou execute o mesmo roteiro em sequência).
5. **Consolidar resumo:** Após resolver as questões, redija o caderno teórico seguindo a diretriz de escrita acima. O caderno ensina os tópicos da prova de forma completa e organizada por assunto; o `<Theory>` de cada questão continua autossuficiente e focado no que aquela questão usa. A sobreposição entre os dois é esperada: não remeta um ao outro.
6. **Revisar:** Releia o caderno conferindo se a teoria cobre tudo o que as questões resolvidas usam, se cada fórmula confere com as resoluções e se cada `<QuestionCard>` aparece logo após a teoria que ele exercita (para questões que usam vários tópicos, depois do último deles).
7. **Validar:** Rode `npm run validate:docs -- archive/<materia>` e corrija todos os erros (ids de `<QuestionCard>`/`relatedQuestions`, âncoras de seção, KaTeX, imagens).

## 4. Orquestração de Subagentes

Delegue a resolução quando houver mais de uma avaliação ou mais de ~6 questões e o ambiente oferecer subagentes: um subagente por avaliação (divida avaliações longas em blocos de questões). Abaixo disso, ou sem subagentes, resolva você mesmo, seguindo o mesmo roteiro em sequência.

### 4.1 Preparação (agente principal)

Antes de delegar, defina para cada subagente:

- **Fonte:** caminho exato do arquivo da avaliação, como está no disco (não presuma pastas ou nomes padronizados), e as questões ou páginas que lhe cabem.
- **Identificação:** nome da avaliação (`exam`) e ano (`year`) lidos do próprio documento, e o padrão de id `<avaliacao>-<ano>-q<N>` (ex.: `p1-2024-q3`). Confira os ids já existentes em `archive/<materia>/questoes/` para não haver colisão.
- **Tópicos:** os `topic`/`topicSlug` já usados na matéria, para que questões do mesmo assunto fiquem agrupadas.

### 4.2 Modelo de prompt

Preencha os campos entre `< >` e envie o texto abaixo pela ferramenta de subagentes do seu ambiente:

```text
Leia e siga .agents/skills/explain-question/SKILL.md e as regras comuns que ela referencia.

Tarefa: resolver as questões <todas | 1 a 4 | páginas 2-5> de <caminho/do/arquivo.pdf>.
Matéria: <materia>  |  Tag: <tag>  |  Avaliação (exam): <P1>  |  Ano (year): <2024>
Ids e arquivos: <p1-2024>-q<N>, salvos em archive/<materia>/questoes/<id>.mdx
Figuras: archive/<materia>/questoes/<id>-<descricao>.png, referenciadas como "./<id>-<descricao>.png"
Tópicos já usados na matéria (reutilize quando couber): <topic (topicSlug); ...>

Restrições:
- Crie apenas os arquivos dessas questões e as figuras delas; não altere outros arquivos.
- Arquivos intermediários vão para um diretório temporário fora do repositório e são apagados ao final.
- Antes de responder, rode npm run validate:docs -- <arquivos criados> e corrija os erros.

Responda, para cada questão: id, arquivo, topic, conceitos e fórmulas usados na resolução,
resposta final e dúvidas (enunciado ilegível, gabarito incerto, figura não recortada).
```

### 4.3 Execução e consolidação

1. **Espera:** após lançar os subagentes, aguarde os resultados da forma que seu ambiente os entrega, sem consultar o estado deles em laço.
2. **Conferência:** confirme que cada questão relatada existe e passou no validador, e repasse ao usuário as dúvidas relatadas.
3. **Caderno teórico:** a partir dos conceitos e fórmulas relatados, redija o caderno (`archive/<materia>/resumos/<slug>.mdx`) garantindo que a teoria cubra tudo o que as resoluções usam. Liste todos os ids em `relatedQuestions`.
4. **QuestionCard:** insira `<QuestionCard id="<id-da-questao>" />` logo após a explicação do tópico que a questão exercita. Se a questão usa vários tópicos, o card vai depois do último deles, para que toda a teoria necessária venha antes.

## 5. Formato de Saída — Resumo Teórico

Crie os capítulos teóricos (`archive/<materia>/resumos/NN-slug-do-assunto.mdx`) seguindo rigorosamente a estrutura abaixo. Convenções:

- Um caderno por execução, cobrindo as avaliações processadas; divida em mais capítulos só se passar de ~10 seções.
- `NN`, `chapter` e `order` continuam a numeração dos cadernos existentes em `resumos/` (começam em 1 numa matéria nova).
- `sections` tem uma entrada por título `##`, com o mesmo texto e na mesma ordem; o `id` segue `sec-<capítulo>-<n>-<slug>`, em minúsculas, sem acentos, e cada `##` é precedido pela âncora `<div id="<id>"></div>`.

```mdx
---
materia: "<materia>"
tags:
  - "<tag>"
title: "Título do Capítulo"
topic: "Tópico"
chapter: 1
order: 1
description: "Descrição breve do capítulo."
relatedQuestions:
  - "<id-questao-1>"
  - "<id-questao-2>"
sections:
  - id: "sec-1-1-titulo-da-secao"
    title: "1.1 Título da Seção"
  - id: "sec-1-2-outra-secao"
    title: "1.2 Outra Seção"
---

<div id="sec-1-1-titulo-da-secao"></div>

## 1.1 Título da Seção

[Explicação teórica completa aqui, focada em resultados práticos sem demonstrações complexas]

[Fórmulas em KaTeX: $x$ ou $$y$$]

<!-- Inserção contextual do card da questão referenciada acima: LOGO APÓS a teoria correspondente -->
<QuestionCard id="<id-questao-1>" />

<div id="sec-1-2-outra-secao"></div>

## 1.2 Outra Seção

[Continuar a teoria para o próximo tópico...]

<QuestionCard id="<id-questao-2>" />
```
