# Mail in

Administration › **Mail in** runs an SMTP server receiving mail: it lets users turn mail into notes (Settings › Mail to note).

- **Host name** and **accepted domains:** users' addresses use the first domain, or the host name. Point the domain's MX record to this server, or to the front server relaying to it.
- **Allowed senders:** the IPs or ranges allowed to connect; blank lets anyone in. Behind a front SMTP server, list it, and turn on the PROXY protocol if it sends one.
- **Port 25** needs root, or the `CAP_NET_BIND_SERVICE` capability. With Docker, listen on 2525 and publish it as 25.
- **STARTTLS:** a certificate and key in PEM. A renewed certificate is picked up on its own.
- Changes apply at once. Each address takes at most 100 mails a day.
