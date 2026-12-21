# Finzap — Controle financeiro pessoal com Telegram

Finzap é um sistema web de controle financeiro pessoal integrado ao Telegram. O projeto permite cadastrar contas, cartões, categorias e transações manuais ou via bot, acompanhar faturas de cartão de crédito, controlar status pago/pendente, consultar dashboard e relatórios com filtros de período e receber notificações automáticas.

O sistema foi desenvolvido com foco em uso pessoal, simplicidade operacional e integração prática com Supabase, Vercel e Telegram Bot API.

---

## Sumário

- [Principais recursos](#principais-recursos)
- [Stack utilizada](#stack-utilizada)
- [Arquitetura geral](#arquitetura-geral)
- [Módulos do sistema](#módulos-do-sistema)
- [Regras financeiras implementadas](#regras-financeiras-implementadas)
- [Integração com Telegram](#integração-com-telegram)
- [Notificações automáticas](#notificações-automáticas)
- [Faturas e parcelamentos](#faturas-e-parcelamentos)
- [Design e experiência visual](#design-e-experiência-visual)
- [Correções e melhorias realizadas](#correções-e-melhorias-realizadas)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Configuração do Supabase](#configuração-do-supabase)
- [Configuração do Telegram](#configuração-do-telegram)
- [Deploy na Vercel](#deploy-na-vercel)
- [Como rodar localmente](#como-rodar-localmente)
- [Estrutura de pastas](#estrutura-de-pastas)
- [Fluxos de teste recomendados](#fluxos-de-teste-recomendados)
- [Roadmap sugerido](#roadmap-sugerido)

---

## Principais recursos

### Controle financeiro

- Cadastro de receitas e despesas.
- Cadastro de contas bancárias, carteiras, dinheiro, Pix, investimentos e cartões de crédito.
- Controle de transações pagas e pendentes.
- Cálculo separado de despesas pagas e pendentes.
- Categorias personalizadas com ícones e cores.
- Filtros por período, busca e status.
- Exportação CSV em relatórios.

### Cartões de crédito e faturas

- Cadastro de cartões com:
  - dia de fechamento da fatura;
  - dia de vencimento da fatura.
- Geração automática de faturas com base em `invoice_month` e `due_date`.
- Controle de faturas abertas, parcialmente pagas e quitadas.
- Registro de pagamentos parciais ou integrais, limitado ao saldo pendente.
- Histórico de pagamentos por fatura, com distribuição automática entre as compras mais antigas.
- Saldo pago e restante acompanhado em cada compra, sem alterar seu valor original.
- Desfazimento individual de cada pagamento com reversão das alocações e do lançamento bancário.
- Visualização de compras dentro da fatura por expansão.
- Parcelamento manual e via Telegram.
- Distribuição automática de parcelas nos meses corretos.

### Telegram

- Vinculação de usuário ao bot por código.
- Cadastro de transações via mensagem.
- Interpretação de texto natural para lançamentos financeiros.
- Fluxo conversacional quando a mensagem está incompleta.
- Reconhecimento de conta/cartão, categoria, valor, data e parcelamento.
- Testes de notificações diretamente pela interface.

### Notificações

- Lembretes de contas e faturas via Telegram.
- Resumo semanal via Telegram.
- Configurações pela interface:
  - ativar/desativar lembretes;
  - ativar/desativar resumo semanal;
  - escolher quantos dias antes avisar;
  - escolher dia e horário do resumo semanal.

### Interface

- Layout flutuante premium com sidebar e topbar arredondadas.
- Menu lateral com microanimações.
- Menu inferior mobile.
- Avatar com gradiente.
- Cards com sombras suaves e bordas arredondadas.
- Ícones de bancos/cartões em formato circular.
- Ajustes visuais em contas, categorias, transações e faturas.

---

## Stack utilizada

### Frontend

- React
- TypeScript
- Vite
- React Router
- Tailwind CSS
- shadcn/ui
- Lucide React
- Recharts
- Sonner

### Backend e dados

- Supabase Auth
- Supabase Database/PostgreSQL
- Supabase Storage
- Supabase Row Level Security

### Deploy e automações

- Vercel
- Vercel Serverless Functions
- Vercel Cron Jobs
- Telegram Bot API

---

## Arquitetura geral

O sistema é composto por uma aplicação React hospedada na Vercel, conectada diretamente ao Supabase para autenticação e persistência de dados. As integrações com Telegram e rotinas automáticas são feitas por funções serverless em `/api`.

Fluxo geral:

```text
Usuário → Interface React → Supabase
Usuário → Telegram Bot → Webhook Vercel → Supabase
Vercel Cron → Rotinas de notificação → Telegram Bot API
```

---

## Módulos do sistema

### Dashboard

Página inicial do sistema com visão consolidada do período selecionado.

Inclui:

- saldo total;
- receitas do período;
- despesas pagas;
- despesas pendentes;
- resultado do período;
- despesas por categoria;
- últimas transações;
- alerta de Telegram desconectado quando aplicável.

O dashboard usa dados reais do Supabase e filtros de período.

### Transações

Tela para cadastro, edição, exclusão e filtragem de lançamentos.

Funcionalidades:

- nova transação com expansão animada;
- tipo: receita ou despesa;
- descrição;
- valor total;
- data da compra;
- conta;
- categoria;
- status pago/pendente;
- compra parcelada;
- quantidade de parcelas;
- filtros por período, tipo, origem e status;
- edição e exclusão;
- marcação rápida como pago/pendente.

### Categorias

Gerenciamento de categorias financeiras.

Inclui:

- cadastro de categoria;
- tipo receita/despesa/ambos;
- ícone;
- cor;
- total lançado por categoria;
- cards com ícones circulares.

### Contas

Gerenciamento de contas e cartões.

Inclui:

- cadastro de bancos, carteiras, Pix, dinheiro, investimentos e cartões;
- logos automáticos para bancos/cartões conhecidos;
- cartões com fechamento e vencimento de fatura;
- edição de contas;
- proteção contra exclusão de contas com transações vinculadas;
- cards compactos com logo circular.

### Faturas

Tela dedicada ao acompanhamento de faturas de cartão.

Inclui:

- agrupamento por cartão e mês de fatura;
- valor total;
- valor pago;
- valor pendente;
- vencimento;
- status aberta/paga;
- botão para marcar fatura como paga;
- visualização expansível das compras;
- filtro por mês/ano.

### Relatórios

Tela analítica com filtros e exportação.

Inclui:

- filtro de período;
- totais de receitas, despesas, pagas e pendentes;
- resultado do período;
- contagem e valor via Telegram;
- categoria principal de despesa;
- gráfico de despesas por categoria;
- últimas movimentações;
- exportação CSV.

### Assistente Telegram

Tela para configuração e operação do bot.

Inclui:

- status conectado/desconectado;
- geração de código de vínculo;
- comando `/start` pronto para copiar;
- URL de webhook;
- simulador de interpretação de mensagens;
- botão para testar lembretes;
- botão para enviar resumo semanal agora;
- instruções rápidas de configuração.

### Configurações

Tela para perfil e preferências.

Inclui:

- nome;
- e-mail;
- moeda;
- fuso horário;
- preferências de notificação;
- dias antes para lembrete;
- dia do resumo semanal;
- horário do resumo semanal;
- acesso às configurações do Telegram.

---

## Regras financeiras implementadas

### Status pago/pendente

O sistema diferencia transações pagas e pendentes.

Regra principal:

```text
Receitas contam como entrada.
Despesas pendentes aparecem como compromisso futuro.
Despesas pagas afetam o saldo das contas comuns.
Cartões de crédito concentram valores como dívida/fatura.
```

### Contas comuns

Para contas bancárias, carteira, Pix, dinheiro e investimentos:

```text
Despesa pendente não deve reduzir saldo.
Despesa paga deve reduzir saldo.
Receita deve aumentar saldo.
```

### Cartões de crédito

Para cartões:

```text
Compras entram como dívida/fatura.
Parcelas são distribuídas por mês de fatura.
Fatura paga deixa de pesar como pendência do cartão.
```

### Regra central de saldo

Foi removido o recálculo local de saldo no frontend da tela Transações. A regra central deve ser mantida no Supabase para evitar divergências entre telas.

Isso evita conflitos como:

```text
saldo = saldo inicial + receitas - todas as despesas
```

Essa regra antiga ignorava o status pago/pendente e os cartões de crédito.

---

## Integração com Telegram

O Telegram funciona por meio de um webhook hospedado na Vercel.

Fluxo de uso:

1. Usuário cria bot no BotFather.
2. Token é cadastrado nas variáveis de ambiente da Vercel.
3. Webhook é configurado para `/api/telegram/webhook`.
4. Usuário gera código de vínculo no sistema.
5. Usuário envia `/start CODIGO` para o bot.
6. Bot passa a reconhecer e registrar mensagens do usuário.

Exemplos de mensagens aceitas:

```text
gastei 35 no almoço
recebi 3500 de salário
comprei 1200 em 6x no Santander
paguei 90 de internet ontem
gastei 45 no mercado pelo Nubank
```

### Fluxo conversacional

Quando a mensagem não tem todas as informações, o bot pode perguntar o que falta, como:

- valor;
- categoria;
- conta/cartão;
- data;
- status;
- quantidade de parcelas.

A conversa foi ajustada para evitar reaproveitar dados da transação anterior em um novo lançamento.

---

## Notificações automáticas

### Lembretes

Endpoint:

```text
/api/notifications/reminders
```

Modo de teste:

```text
/api/notifications/reminders?test=1
```

O modo de teste envia uma mensagem de validação para o Telegram conectado, sem depender de fatura vencendo no período exato.

### Resumo semanal

Endpoint:

```text
/api/notifications/weekly-summary
```

Modo forçado/teste:

```text
/api/notifications/weekly-summary?force=1
```

### Cron jobs

Como o plano Hobby da Vercel permite apenas cron diário, o `vercel.json` foi ajustado para rodar as rotinas uma vez por dia.

---

## Faturas e parcelamentos

### Parcelamento manual

Na tela Transações, ao selecionar uma despesa em cartão de crédito, o sistema exibe:

- compra parcelada;
- quantidade de parcelas.

Ao salvar, o sistema:

- divide o valor total;
- cria uma transação por parcela;
- marca todas como pendentes;
- preenche `installment_number` e `installment_total`;
- calcula `invoice_month`;
- calcula `due_date`.

### Parcelamento via Telegram

Mensagens como:

```text
compra 1200 6x no Santander no dia 24/02/26
```

são interpretadas como compra parcelada e distribuídas conforme o fechamento/vencimento do cartão.

### Data de compra e fatura

O sistema usa a data da compra para decidir em qual fatura a parcela entra.

Exemplo:

```text
Cartão fecha dia 20.
Compra em 24/02 entra na próxima fatura.
```

---

## Design e experiência visual

Foram feitos ajustes importantes na interface:

- sidebar flutuante;
- topbar flutuante;
- bordas arredondadas;
- sombras suaves;
- fundo com gradientes discretos;
- avatar premium com gradiente;
- menu mobile inferior;
- cards mais compactos;
- ícones circulares;
- animação de expansão em formulários;
- hover elegante em menus e botões;
- visual mais moderno nas telas internas.

Também foi criado um ícone visual para o sistema com conceito de controle financeiro e Telegram. Ele deve ser usado como favicon, logo do app e referência visual do bot.

---

## Correções e melhorias realizadas

### Contas e cartões

- Adicionado suporte a fechamento e vencimento de cartão.
- Corrigidos logos de bancos/cartões como Porto e Shopee.
- Padronizados ícones em formato circular.
- Ajustado tamanho do ícone do menu.
- Melhorados cards de contas com sombra leve e sem gradiente excessivo.

### Transações

- Corrigido botão de editar que não abria.
- Adicionado campo pago/pendente.
- Adicionado parcelamento manual.
- Corrigida criação de parcelas com datas corretas.
- Corrigido lançamento via Telegram que colocava tudo no Nubank.
- Corrigido fluxo que repetia lançamento anterior no bot.
- Corrigido comportamento de categoria quando não informada.
- Removido recálculo local de saldo no frontend.

### Dashboard

- Corrigida indicação de Telegram conectado/desconectado.
- Adicionado filtro por período.
- Separadas despesas pagas e pendentes.
- Ajustada leitura de dados reais do Supabase.

### Relatórios

- Restaurada exportação CSV após inclusão dos filtros.
- Adicionado filtro de período.
- Separados valores pagos e pendentes.
- Ajustada consistência com Dashboard.

### Faturas

- Criada aba Faturas substituindo Metas.
- Agrupadas compras por cartão e mês.
- Adicionado filtro mês/ano.
- Compras ocultas por padrão com opção de expandir.
- Corrigida exibição dos logos igual à tela Contas.
- Adicionado controle de status da fatura.

### Notificações

- Ajustados crons para compatibilidade com plano Hobby da Vercel.
- Criado teste de resumo semanal.
- Criado teste de lembrete independente de vencimentos reais.
- Removidos alertas de orçamento, já que a aba foi desativada.
- Adicionados controles de notificação na tela Configurações.

### Layout e navegação

- Removidas abas Metas e Orçamentos.
- Removidas rotas antigas `/app/goals` e `/app/budgets`.
- Removidos arquivos antigos `Goals.tsx` e `Budgets.tsx`.
- Limpo `mock-data.ts` removendo dados antigos de metas e orçamentos.
- Adicionado layout flutuante premium.
- Adicionado menu mobile inferior.

---

## Variáveis de ambiente

Configure na Vercel e, se for rodar localmente, no arquivo `.env`.

```env
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
TELEGRAM_BOT_TOKEN=
VITE_TELEGRAM_BOT_USERNAME=
CRON_SECRET=
NOTIFICATIONS_CRON_SECRET=
```

Observações:

- `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` são usadas no frontend.
- `SUPABASE_SERVICE_ROLE_KEY` é usada nas funções serverless.
- `TELEGRAM_BOT_TOKEN` é usado para webhook e envio de mensagens.
- `VITE_TELEGRAM_BOT_USERNAME` permite abrir o bot pela interface.
- `CRON_SECRET` ou `NOTIFICATIONS_CRON_SECRET` protegem rotas de cron quando necessário.

---

## Configuração do Supabase

O projeto utiliza tabelas como:

```text
profiles
accounts
categories
transactions
telegram_links
notification_settings
```

Campos importantes usados pelo sistema:

### accounts

```text
id
user_id
name
type
initial_balance
current_balance
color
icon
statement_closing_day
payment_due_day
```

### transactions

```text
id
user_id
account_id
category_id
type
amount
description
transaction_date
purchase_date
due_date
invoice_month
paid
paid_at
source
installment_number
installment_total
```

### telegram_links

```text
id
user_id
link_code
telegram_user_id
telegram_username
telegram_first_name
is_active
linked_at
```

### notification_settings

```text
user_id
bill_reminders_enabled
weekly_telegram_summary_enabled
email_notifications_enabled
bill_reminder_days_before
weekly_summary_day
weekly_summary_hour
budget_alerts_enabled
```

---

## Configuração do Telegram

### Criar bot

1. Abra o Telegram.
2. Converse com `@BotFather`.
3. Use `/newbot`.
4. Copie o token gerado.
5. Cadastre o token em `TELEGRAM_BOT_TOKEN` na Vercel.

### Configurar webhook

Use a URL do projeto:

```text
https://SEU_DOMINIO.vercel.app/api/telegram/webhook
```

Endpoint Telegram:

```text
https://api.telegram.org/botSEU_TOKEN/setWebhook?url=https://SEU_DOMINIO.vercel.app/api/telegram/webhook
```

### Verificar webhook

```text
https://api.telegram.org/botSEU_TOKEN/getWebhookInfo
```

Se aparecer erro `401 Unauthorized`, revise as variáveis de ambiente e faça redeploy.

---

## Deploy na Vercel

### Requisitos

- Repositório conectado à Vercel.
- Variáveis de ambiente configuradas.
- Supabase configurado.
- Telegram Bot Token configurado.

### Cron jobs

O arquivo `vercel.json` deve respeitar o limite do plano Hobby:

```json
{
  "crons": [
    {
      "path": "/api/notifications/reminders",
      "schedule": "0 12 * * *"
    },
    {
      "path": "/api/notifications/weekly-summary",
      "schedule": "0 12 * * *"
    }
  ]
}
```

No plano Hobby, cron de hora em hora como `0 * * * *` não é permitido.

---

## Como rodar localmente

### Instalar dependências

```bash
npm install
```

### Rodar em desenvolvimento

```bash
npm run dev
```

### Build

```bash
npm run build
```

### Preview

```bash
npm run preview
```

---

## Estrutura de pastas

```text
api/
  notifications/
    reminders.js
    weekly-summary.js
  telegram/
    webhook.js

src/
  components/
    AppLayout.tsx
    ui/
  lib/
    supabase.ts
    mock-data.ts
    bank-logos.ts
    default-categories.ts
    profile.ts
  pages/
    Accounts.tsx
    Auth.tsx
    AuthCallback.tsx
    Categories.tsx
    Dashboard.tsx
    Invoices.tsx
    Onboarding.tsx
    Reports.tsx
    Settings.tsx
    TelegramAssistant.tsx
    Transactions.tsx
```

---

## Fluxos de teste recomendados

### Teste de conta comum

1. Criar uma conta bancária.
2. Criar despesa pendente.
3. Confirmar que o saldo não diminui.
4. Marcar como paga.
5. Confirmar que o saldo diminui.

### Teste de cartão

1. Criar cartão com fechamento e vencimento.
2. Criar compra parcelada.
3. Verificar se as parcelas aparecem em Transações.
4. Verificar se as faturas aparecem em Faturas.
5. Marcar fatura como paga.
6. Confirmar que o status muda corretamente.

### Teste Telegram

1. Vincular bot pelo código.
2. Enviar mensagem simples:

```text
gastei 20 no mercado
```

3. Enviar mensagem parcelada:

```text
comprei 600 em 3x no Nubank
```

4. Confirmar lançamento no sistema.

### Teste notificações

Resumo semanal:

```text
/api/notifications/weekly-summary?force=1
```

Lembretes:

```text
/api/notifications/reminders?test=1
```

---

## Roadmap sugerido

Próximas melhorias recomendadas:

- Aplicar o ícone oficial gerado como favicon, logo e imagem do bot.
- Replicar o layout premium nas telas de login e cadastro.
- Criar tela de auditoria de saldo/fatura.
- Permitir desfazer pagamento de fatura.
- Permitir pagamento parcial de fatura.
- Melhorar edição de compras parceladas em lote.
- Adicionar importação de extrato CSV/OFX.
- Criar relatórios comparativos mês a mês.
- Adicionar PWA para uso como aplicativo instalado.
- Adicionar testes automatizados para regras financeiras.

---

## Status atual

O sistema já possui base funcional completa para:

```text
controle financeiro pessoal
cartões e faturas
parcelamentos
Telegram bot
notificações
relatórios
layout responsivo premium
```

A prioridade atual é manter a consistência das regras financeiras entre Supabase, Dashboard, Transações, Contas, Faturas e Relatórios.
