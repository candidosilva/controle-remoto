# Controle Remoto LG (PWA)

Controle remoto para TV LG webOS com direcionais, OK e volume. Ele fala **direto com a TV** pelo Wi-Fi, sem servidor intermediário.

## 1. Publicar o app (uma única vez)

O Android só instala um PWA que venha de um endereço **HTTPS**. O jeito mais simples e gratuito é o GitHub Pages:

1. Crie uma conta em github.com e um repositório público, por exemplo `controle-lg`.
2. Em **Add file → Upload files**, envie todo o conteúdo desta pasta (`index.html`, `app.js`, `style.css`, `sw.js`, `manifest.webmanifest` e a pasta `icons`).
3. Em **Settings → Pages**, escolha *Branch: main / (root)* e salve.
4. Em cerca de 1 minuto, o app fica disponível em `https://SEU-USUARIO.github.io/controle-lg/`.

Também funciona em qualquer outra hospedagem estática com HTTPS, como Netlify ou Cloudflare Pages.

## 2. Instalar no celular

1. Abra o endereço acima no **Chrome** do Android.
2. Toque em **⋮ → Instalar app** (ou **Adicionar à tela inicial**).

A partir daí o app fica guardado no celular e abre mesmo sem internet. Só precisa do Wi-Fi da casa.

## 3. Preparar a TV

- Ligue a TV e conecte-a ao mesmo Wi-Fi do celular.
- Ative **LG Connect Apps** ou **Ligar via Wi-Fi / Mobile TV On**. O nome muda conforme o modelo e fica em *Configurações → Geral → Dispositivos/Rede*.
- Anote o IP da TV (*Rede → Wi-Fi → Configurações avançadas*). Se puder, fixe esse IP no roteador para ele não mudar.

## 4. Primeira conexão (automática)

1. Abra o app. Ele já começa a **procurar a TV no Wi-Fi** sozinho.
2. Quando o Chrome pedir para **acessar dispositivos na rede local**, toque em **Permitir**. Sem essa permissão, a busca não funciona.
3. A TV mostra um pedido de conexão. Aceite com o controle original.

Pronto. O pareamento fica salvo e, nas próximas vezes, o app conecta direto.

Para procurar de novo (por exemplo, se o IP da TV mudou), toque na engrenagem e depois em **Procurar TV no Wi-Fi**.

### Como a busca funciona e quais são os limites

Apps nativos usam um "anúncio" da TV na rede (SSDP), mas o navegador não tem acesso a isso nem sabe o IP do próprio celular. Por isso, o app:

1. descobre a faixa da rede testando os endereços de roteador mais comuns (`192.168.0.1`, `192.168.1.1`, `192.168.15.1` da Vivo, `192.168.100.1` da Claro etc.);
2. testa os 254 endereços dessa faixa nas portas da TV LG (3000 e 3001). Isso leva de 10 a 20 segundos.

Se a sua rede usar uma faixa incomum, abra **Digitar IP manualmente** e preencha **Rede para procurar** (por exemplo, `192.168.7`).

Se a busca listar só **"Aparelhos na rede (um deles pode ser a TV)"**, a TV provavelmente usa só a porta segura, que tem um certificado próprio. Toque no aparelho certo. Se não conectar, toque em **Liberar certificado**, escolha **Avançado → Continuar** no aviso do Chrome, volte e toque em **Conectar**. O Chrome pode esquecer essa liberação depois de alguns dias.

## Uso

- **Direcionais e OK**: toque para um comando. Segure para repetir.
- **VOL − / +**: segure para mudar o volume continuamente.
- **Bolinha de status** (topo): vermelha = desconectado (toque para reconectar), amarela = conectando ou esperando confirmação na TV, verde = conectado.
- **Engrenagem**: troca o IP ou apaga o pareamento.

## Testar no PC (opcional)

Na pasta do projeto, rode `npx serve .` e abra `http://localhost:3000`. Em `http`, o app usa a porta 3000 da TV sem certificado, mas em TVs LG mais novas essa porta pode estar desativada.
