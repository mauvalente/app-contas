# Minhas Contas (PWA + Google Sheets)

App de celular para registrar pagamentos e recebimentos. Cada pessoa entra com a própria conta Google, e os registros dela vão para uma aba só dela na planilha.

## Arquivos

| Arquivo | O que é |
|---|---|
| `index.html` | O app inteiro (telas, estilos e lógica) |
| `manifest.webmanifest`, `icons/` | Permitem instalar na tela inicial do celular |
| `sw.js` | Service worker: abre rápido e funciona offline |
| `google-apps-script/Code.gs` | Script que você cola na planilha (o "endpoint") |
| `capacitor.js` | Ponte do app Android; no navegador e no iPhone fica inativa |
| `android-app/` | Projeto do app Android (avisos de vencimento) e o script que gera o APK |

## 1. Publicar o app (endereço fixo)

O login do Google só funciona num endereço fixo com HTTPS, então publique primeiro:

- **Netlify Drop**: em https://app.netlify.com/drop, arraste a pasta `app-contas`. Depois, em *Site configuration → Change site name*, escolha um nome, por exemplo `minhas-contas` → `https://minhas-contas.netlify.app`.
- **GitHub Pages** também serve.

Anote o endereço, sem barra no final. Ele é usado no passo 2.

## 2. Google Cloud: ID do cliente para o login (uma vez)

1. Acesse https://console.cloud.google.com e crie um projeto (ex.: "Minhas Contas").
2. Menu → **APIs e serviços → Tela de permissão OAuth** (pode aparecer como **Google Auth Platform**). Clique em *Começar*:
   - Nome do app: `Minhas Contas`; e-mail de suporte: o seu.
   - Público: **Externo**.
   - Em **Público-alvo / Usuários de teste**, adicione o seu e-mail e o dela. Enquanto o app estiver em "Teste", só esses e-mails conseguem entrar, uma trava a mais.
3. **Clientes → Criar cliente**:
   - Tipo: **Aplicativo da Web**.
   - **Origens JavaScript autorizadas**: o endereço do passo 1 (ex.: `https://minhas-contas.netlify.app`). Para testar no computador, adicione também `http://localhost:8000`.
   - Não precisa de URI de redirecionamento.
4. Copie o **ID do cliente** (termina em `.apps.googleusercontent.com`).

## 3. Planilha e script

1. Na planilha: **Extensões → Apps Script**. Apague o que tiver e cole o `Code.gs`.
2. No topo do script, preencha:
   - `CLIENT_ID`: o ID do passo 2.
   - `USUARIOS`: os e-mails que podem entrar e o nome da aba de cada um.
   - `MIGRAR_ABA_ANTIGA_PARA`: o seu e-mail. No seu primeiro login, a aba antiga "Registros" vira a sua aba e nada se perde.
3. **Configurações do projeto** (engrenagem à esquerda) → fuso `America/Sao_Paulo`.
4. Selecione a função `setup` e clique em **▶ Executar**. Autorize: agora o script também pede acesso a "serviço externo", que ele usa para confirmar o login com o Google.
5. **Implantar**:
   - Primeira vez: *Nova implantação → App da Web*, com *Executar como: Eu* e *Quem pode acessar: Qualquer pessoa*.
   - Já existia: *Gerenciar implantações → ✏️ → Versão: Nova versão → Implantar* (a URL continua a mesma).

> "Qualquer pessoa" só deixa o app **chamar** o script. Nenhum dado é lido nem gravado sem uma sessão criada por um login Google de um e-mail que está em `USUARIOS`. A planilha continua privada no seu Drive.

## 4. No celular

1. Abra o endereço do app e instale:
   - Android (Chrome): menu ⋮ → **Instalar app**.
   - iPhone (Safari): Compartilhar → **Adicionar à Tela de Início**.
2. Na **engrenagem**, cole a URL `/exec` do script e toque em Salvar.
3. Toque em **Fazer login com o Google**. Pronto: o celular fica logado e não pede de novo.

## Como funciona o login

- O Google confirma quem é a pessoa, e o script confere se o e-mail está em `USUARIOS`.
- O script devolve uma **chave de sessão** que fica salva no navegador do celular. Ela vale 180 dias (`SESSAO_DIAS`) e se renova sozinha com o uso.
- Na planilha só fica guardado um "hash" da chave, e não a chave em si.
- **Sair desta conta** (na engrenagem) invalida a chave daquele celular.
- Perdeu um celular? No editor do script, rode `revogarTodasAsSessoes`. Todos terão que entrar de novo.
- Tirar um e-mail de `USUARIOS` bloqueia essa pessoa na hora, mesmo que ela já estivesse logada.

## Como funciona o app

- **Cada pessoa vê só os próprios registros.** Os dados de todos só se juntam na planilha, cada um na sua aba.
- **Tela inicial**: o mês atual no topo (recebido, pago, saldo, previsto e no cartão); **A vencer** em grupos que abrem e fecham (Vencidas, Hoje e amanhã, Esta semana, Mais tarde), e o app lembra quais você deixou abertos; **Cartões** com as faturas; gráfico dos **últimos 6 meses** (entradas × saídas); e a lista dos outros **meses**. Tocar num mês (ou numa barra do gráfico) abre a tela do mês.
- **Tela do mês**: o resumo no topo e três abas. **Lançamentos**: o que vence no mês, agrupado, e a lista do que já foi pago ou recebido. **Por categoria**: gastos e recebimentos por categoria com barras e comparação com o mês anterior (as compras no crédito contam pela data da compra; pagamento de fatura fica de fora). **Cartões**: compras no crédito feitas no mês e as faturas que vencem nele.
- **＋**: data (hoje por padrão; toque para abrir o calendário), tipo, valor, descrição com **negrito**, *itálico* e emojis, e categoria (digite uma nova ou escolha uma existente).
- **Situação**: Pago / A pagar (ou Recebido / A receber). Escolher uma data futura já marca "A pagar".
- **A vencer**: no topo da tela inicial, tudo que está pendente, com destaque para vencido, "vence hoje" e "vence amanhã". O botão **Paguei ✓** (ou **Recebi ✓**) marca na hora.
- **Saldo do mês**: conta só o que já saiu ou entrou de fato. O pendente aparece em "Previsto", e as compras no crédito aparecem em "No cartão de crédito", porque o dinheiro só sai quando a fatura é paga.
- **Forma de pagamento** (opcional): Pix, Crédito, Débito, Boleto, Dinheiro ou Fatura do cartão. O app lembra a última usada.
  - **Crédito**: escolha o cartão. A compra conta como gasto (na categoria dela), mas não sai do saldo no dia. O app mostra em qual fatura ela entra.
  - **Fatura do cartão**: o pagamento do boleto da fatura. Ele sai do saldo, mas **não é um gasto novo**: as compras dele já foram lançadas uma a uma.
- **Cartões** (Ajustes → Cartões de crédito): nome, dia do fechamento e dia do vencimento. Compras a partir do dia do fechamento entram na fatura seguinte. Cada pessoa tem os próprios cartões.
- **Prévia das faturas**: na tela inicial, cada cartão mostra a fatura aberta (somando as compras até agora) e as fechadas dos últimos meses. Numa fatura fechada, **Lançar pagamento** abre o formulário já preenchido (valor, vencimento, cartão), e o lançamento entra em "A vencer", podendo ter aviso.
- **Editar / excluir**: toque num registro para editar. **Excluir registro** pede um segundo toque para confirmar.
- **Engrenagem**: conta logada e botão Sair, URL do script e URLs já usadas (o ✕ remove do aparelho).
- **Sem internet**: registros, edições e exclusões ficam no aparelho como "aguardando envio" e sobem quando a conexão voltar.
- Linhas digitadas direto na planilha ganham um ID automático para poderem ser editadas pelo app.
- Na planilha, negrito fica como `*texto*` e itálico como `_texto_`.
- Na planilha, a coluna **H (Situação)** mostra Pago, A pagar, Recebido ou A receber. Registros antigos sem situação contam como pagos.
- Colunas **J (Forma)**, **K (Cartão)** e **L (Vencimento da fatura)**. Ao levar os dados para a planilha de gastos: some as categorias **sem** as linhas "Fatura do cartão", para não contar o mesmo gasto duas vezes. A coluna L diz em qual boleto cada compra no crédito será paga.
- Ao atualizar os arquivos do app, aumente o número em `CACHE = 'contas-v18'` no `sw.js` para os celulares baixarem a versão nova.

## Compras parceladas

- Ao cadastrar uma compra no **Crédito**, marque **Parcelado no cartão**, informe o **valor total** e o número de parcelas. O app divide (os centavos que sobram vão na 1ª) e mostra cada parcela com a fatura em que ela cai. **Cada valor pode ser editado.**
- **Compra antiga**: use **Começa na parcela** (ex.: 5 de 10). Só as parcelas 5 a 10 são criadas, a partir da data informada.
- Na **planilha**, cada parcela é uma linha, com a coluna **M (Parcela)**, por exemplo "5/10", e **N (Grupo da parcela)**, que liga as parcelas da mesma compra. A coluna L diz a fatura de cada uma.
- No **app**, parcelas de meses que ainda não chegaram **não aparecem** nas listas nem nos totais do mês. Elas entram quando o mês chega, e já contam nas faturas de cada cartão.
- **Parcelas** (atalho no fim do quadro Cartões): quanto está comprometido em cada mês, a partir de quando fica livre, e cada compra com o progresso ("4/10 pagas") e quanto falta.
- Editar uma parcela: descrição, categoria e cartão mudam em **todas** as parcelas da compra; data e valor só naquela. Na edição dá para excluir só a parcela ou a compra inteira.

## Contas que repetem, Recentes e fatura automática

- **🔁 Repete todo mês** (no cadastro): quando a data da conta passa, o app cria a do mês seguinte, no mesmo dia, como **A pagar** (ou A receber), com o último valor e os mesmos avisos. Você edita o valor quando a conta chegar (luz, água…). No crédito (ex.: uma assinatura), o próximo é lançado no cartão e fica escondido até o dia chegar. Para parar, edite uma ocorrência e desmarque: as próximas criadas pelo app são apagadas. Na planilha, a coluna **O (Recorrente)** liga as ocorrências.
- **Recentes** (topo do formulário): as últimas descrições usadas. Um toque preenche tipo, forma, cartão e categoria; só falta o valor.
- **Fatura automática**: quando uma fatura **fecha** (e ainda não venceu), o app cria sozinho o "A pagar" dela, com o total das compras, na data do vencimento. Se você lançar uma compra atrasada naquela fatura, o valor acompanha enquanto ela não for paga. Faturas que já venceram continuam com o botão **Lançar pagamento**, porque provavelmente já foram pagas por fora.

## Investimentos (opcional)

Os investimentos ficam numa **outra planilha** (a sua de investimentos), na aba **Lançamentos v2**. O mesmo script lê e escreve nela, então a URL e o login continuam os mesmos.

1. No `Code.gs`, preencha `INVESTIMENTOS` com o seu e-mail, o ID da planilha de investimentos (está na URL: `docs.google.com/spreadsheets/d/<ID>/edit`) e o nome da aba. Quem não estiver ali não vê a parte de investimentos.
2. No editor do Apps Script, rode **setup** (▶ Executar) e autorize de novo: agora o Google pede acesso às suas planilhas, porque o script abre a de investimentos.
3. Implantar → Gerenciar implantações → ✏️ → Nova versão.

No app:

- **Tela inicial**: quadro **Investimentos** abaixo dos Cartões (total investido, alocação, investido e proventos do mês). O mês atual mostra **Investido no mês**.
- **Balões de banco** no topo da tela Investimentos (Todos, Mercado Pago, XP, Autocustódia...): mostram quanto há em cada lugar; tocar filtra ativos, proventos e movimentos daquele banco.
- **Investimentos**: abas **Ativos** (quantidade, preço médio, investido e % da carteira, por tipo), **Proventos** (por mês) e **Movimentos**. Tocar num ativo abre o histórico dele; tocar num movimento abre para editar ou excluir.
- **Cadastro**: no **+**, escolha **Investimento**. Operações: Compra, Venda, Rendimento, Troca, Transferir, Retirada (renda fixa) e Taxa (só cripto: desconta quantidade, ex.: taxa de rede). Na aplicação em renda fixa/previdência há o campo **Taxa cobrada** (ex.: carregamento): sai da conta junto (o saldo do mês desconta o total), mas não conta no saldo investido; a tela do ativo mostra "Taxas pagas". No Rendimento de ações/FII/renda fixa há o campo **Imposto retido** (ex.: 30% nos EUA): fica na coluna Taxas como valor negativo e o provento entra líquido. Se uma Venda, Taxa ou Transferência for deixar a quantidade negativa, o app avisa e pede um segundo toque em Salvar. Para renda fixa e rendimentos basta o valor. Em dólar, informe o câmbio ou deixe em branco para a planilha calcular o "Total R$" pelo câmbio do dia.
- **Troca** (ex.: USDT → BTC): uma tela só; o app grava a venda de um e a compra do outro.
- **Transferir** (ex.: Binance → Autocustódia): mudou de lugar, não é compra nem venda. O app grava duas linhas com operação **Transferência**: a saída (quantidade negativa) no banco de origem e a chegada no destino, com o custo pelo preço médio da origem. A taxa da rede (em unidades do ativo) reduz o que chega, sem mudar o custo. Não mexe no saldo do mês. Precisa do script **v8**.
- **Mexe na conta**: marque quando o dinheiro saiu do banco (ou voltou para ele). Só esses entram no saldo do mês. Compra paga com saldo da corretora e proventos que ficam lá não mexem no saldo.
- **Cotações (script v9):** o script cria a aba **Cotações** na planilha de investimentos e inclui sozinho os ativos abertos com fórmulas `GOOGLEFINANCE` (FII/ação → `BVMF:TICKER`, cripto → `CURRENCY:XXXBRL`, exterior → ticker em USD convertido pelo câmbio; WBTC usa BTC, USDT/USDC usam o dólar). Se um código vier errado, corrija a coluna **Código Google**; para ignorar um ativo, apague a linha. Em *Arquivo → Configurações → Cálculo*, escolha **Na alteração e a cada hora** para atualizar com a planilha fechada.
- No app: valor atual e resultado (R$ e %) por ativo, no total, nos balões e na tela inicial. Sem cotação (ou renda fixa), vale o custo/saldo. Cotação com mais de 4 dias aparece com ⚠.

## Testar no computador

`python3 -m http.server 8000` dentro da pasta e abra `http://localhost:8000`. Lembre de ter colocado `http://localhost:8000` nas origens autorizadas do passo 2.

## App Android (com avisos de vencimento)

O mesmo app, empacotado com o Capacitor. A diferença: no Android, um pagamento "A pagar" pode ter **aviso de vencimento**. No cadastro ou na edição, marque **🔔 Avisar sobre o vencimento** e escolha na janela que abre: **no dia anterior**, **no dia do vencimento** ou os dois, sempre às 9h. Sem marcar, não há aviso. As contas com aviso mostram um 🔔 com a data e a hora do próximo.

Os avisos são agendados no próprio celular, então não precisam de servidor nem de internet na hora. Marcou como pago ou excluiu, o aviso é cancelado. No iPhone e no navegador a opção não aparece, mas o que foi escolhido no Android fica guardado. A escolha vai para a **coluna I (Avisos)** da planilha. Contas "A pagar" criadas antes dessa opção continuam com os dois avisos até você editar.

Para conferir se está tudo certo, abra **Ajustes → Avisos de vencimento**. Ali aparecem a permissão de notificações, se o horário é exato ou aproximado, a lista dos próximos avisos e um botão **Enviar aviso de teste**. Na lista de contas, cada pendente com aviso agendado mostra um 🔔 com o dia e a hora.

Um aviso que já passou não é enviado depois. Exemplo: um boleto que vence amanhã, cadastrado hoje às 15h, não recebe o "vence amanhã" (era às 9h de hoje), só o "vence hoje", amanhã às 9h.

Os avisos são agendados sempre que o app abre e sincroniza. Um boleto cadastrado por outro aparelho só ganha aviso no Android depois que o app for aberto lá. Para mudar o horário, altere `AVISO_HORA` no `index.html`.

### 1. Ferramentas no computador (uma vez)

- **Node.js 22** ou mais novo.
- **SDK do Android**: o script usa o mesmo do Laps (`~/.local/share/Android/sdk`), ou o que estiver em `ANDROID_HOME`.
- **JDK 21**: o Capacitor 8 não funciona com o 17 nem com o 25. Instale com `sudo apt install openjdk-21-jdk`. O script acha o 21 sozinho e usa só durante o build, sem mexer no `JAVA_HOME` que o Laps usa (17).

### 2. Gerar o APK

```bash
cd android-app
bash build-android.sh
```

Na primeira vez demora alguns minutos. No fim aparecem o arquivo `android-app/MinhasContas.apk` e o **SHA-1** que vai no próximo passo.

### 3. Google Cloud: cliente Android (uma vez)

No mesmo projeto do Google Cloud do login web: **Clientes → Criar cliente → Android**.

- Nome do pacote: `br.app.minhascontas`
- SHA-1: o que o script mostrou.

Não precisa mudar nada no script da planilha: o app Android usa o mesmo `CLIENT_ID` (o do tipo "Aplicativo da Web"). O cliente Android só autoriza o APK a pedir o login.

> O SHA-1 vem do arquivo `~/.android/debug.keystore` do seu computador. Guarde esse arquivo: se ele mudar (outro computador, formatação), o SHA-1 muda. Aí é preciso cadastrar o novo SHA-1 e reinstalar o app.

### 4. Instalar no celular

1. Mande o `MinhasContas.apk` para o celular (Google Drive, WhatsApp, cabo USB…) e abra o arquivo.
2. O Android vai pedir para **permitir instalar apps desta fonte**: permita.
3. Abra o app, cole a URL do script na engrenagem, entre com o Google e **permita as notificações** quando ele pedir.

Se os avisos atrasarem, em *Configurações → Apps → Minhas Contas → Bateria*, deixe como **Sem restrições**.

### Atualizações

No Android, os arquivos do app vão **dentro** do APK. Quando o app mudar, rode `bash build-android.sh` de novo e instale o APK novo por cima: os dados e o login continuam. No iPhone e no navegador continua automático pelo GitHub Pages.
