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

## 4. Primeira conexão

1. Abra o app, digite o IP e toque em **Conectar**.
2. Na primeira vez, o app mostra **Liberar certificado**. Toque nele e, no aviso do Chrome, escolha **Avançado → Continuar**. Isso é necessário porque a TV usa um certificado próprio. Depois volte ao app.
3. Se o Chrome pedir permissão para acessar **dispositivos na rede local**, toque em **Permitir**.
4. Toque em **Conectar** de novo. A TV mostra um pedido de conexão. Aceite com o controle original.

Pronto. O pareamento fica salvo e a TV não pergunta de novo.

> O Chrome pode "esquecer" a liberação do certificado depois de alguns dias. Se o app parar de conectar, toque em **Liberar certificado** outra vez.

## Uso

- **Direcionais e OK**: toque para um comando. Segure para repetir.
- **VOL − / +**: segure para mudar o volume continuamente.
- **Bolinha de status** (topo): vermelha = desconectado (toque para reconectar), amarela = conectando ou esperando confirmação na TV, verde = conectado.
- **Engrenagem**: troca o IP ou apaga o pareamento.

## Testar no PC (opcional)

Na pasta do projeto, rode `npx serve .` e abra `http://localhost:3000`. Em `http`, o app usa a porta 3000 da TV sem certificado, mas em TVs LG mais novas essa porta pode estar desativada.
