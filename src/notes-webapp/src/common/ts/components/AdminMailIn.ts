import m from "mithril";
import { ask, notify } from "./Toasts";
import { ApiEndpoints } from "../auto/ApiEndpoints";
import { AdminMailIn, AdminResult } from "../auto/api-types";

/** The form's fields, as typed. */
interface Fields {
  hostname: string;
  smtpBindAddress: string;
  smtpPort: string;
  smtpProxyProtocol: boolean;
  smtpTimeoutSeconds: string;
  maxConnections: string;
  /** One per line. */
  acceptedDomains: string;
  /** One per line. */
  allowedFrom: string;
  maxMessageSizeBytes: string;
  certFile: string;
  chainFile: string;
  keyFile: string;
}

type TextKey = Exclude<keyof Fields, "smtpProxyProtocol">;

/** A certificate expiring sooner is warned about: certbot renews 30 days before. */
const EXPIRY_WARNING_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

function formatTime(millis: number): string {
  return new Date(millis).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function fieldsOf(mail: AdminMailIn): Fields {
  return {
    hostname: mail.hostname,
    smtpBindAddress: mail.smtpBindAddress,
    smtpPort: String(mail.smtpPort),
    smtpProxyProtocol: mail.smtpProxyProtocol,
    smtpTimeoutSeconds: String(mail.smtpTimeoutSeconds),
    maxConnections: String(mail.maxConnections),
    acceptedDomains: mail.acceptedDomains.join("\n"),
    allowedFrom: mail.allowedFrom.join("\n"),
    maxMessageSizeBytes: String(mail.maxMessageSizeBytes),
    certFile: mail.certFile,
    chainFile: mail.chainFile,
    keyFile: mail.keyFile,
  };
}

function lines(text: string): string[] {
  return text.split(/[\n,]/).map((line) => line.trim()).filter((line) => line !== "");
}

function changed(mail: AdminMailIn, fields: Fields): boolean {
  const saved = fieldsOf(mail);
  return (Object.keys(saved) as (keyof Fields)[]).some((key) => {
    if (key === "acceptedDomains" || key === "allowedFrom") return lines(fields[key]).join() !== lines(saved[key]).join();
    const value = fields[key];
    return (typeof value === "string" ? value.trim() : value) !== saved[key];
  });
}

/**
 * The SMTP server receiving mail for Notes, saved to config.json's "mailIn". Off, a form to activate
 * it; on, the same form to change it, and a button to turn it off.
 */
export class MailInSection implements m.ClassComponent {
  private mail?: AdminMailIn;
  private fields?: Fields;
  private loadError?: string;
  private busy = false;
  private saved = false;

  oninit() {
    this.load();
  }

  private load() {
    ApiEndpoints.AdminMailIn.call({})
      .then((mail) => {
        const first = !this.mail;
        this.mail = mail;
        // Deactivated: the settings stay in the form, to activate them again.
        if (first || mail.active) this.fields = fieldsOf(mail);
        this.loadError = undefined;
      })
      .catch((err: Error) => (this.loadError = err.message));
  }

  view(): m.Children {
    const mail = this.mail;
    const fields = this.fields;
    if (!mail || !fields) return [m("h2", "Mail in"), this.loadError ? m("p.errormessage", { role: "alert" }, this.loadError) : m("p.muted", "Loading…")];
    const dirty = changed(mail, fields);
    const open = lines(fields.allowedFrom).length === 0;
    const warnings = [
      open && fields.smtpProxyProtocol
        ? "With the PROXY protocol and no allowed senders, anyone reaching the port can claim any address. List your proxy in Allowed senders."
        : null,
      open && lines(fields.acceptedDomains).length === 0 ? "With no accepted domains and no allowed senders, anyone can send mail for any domain." : null,
    ].filter((warning) => warning !== null);

    const text = (key: TextKey, label: string, hint: m.Children, attrs: Record<string, unknown> = {}) =>
      m("label.field", [
        m("span.fieldlabel", label),
        m("input", {
          type: "text", autocomplete: "off", spellcheck: false, ...attrs, value: fields[key], disabled: this.busy,
          oninput: (e: Event) => {
            fields[key] = (e.target as HTMLInputElement).value;
            this.saved = false;
          },
        }),
        m("span.fieldhint", hint),
      ]);
    const list = (key: "acceptedDomains" | "allowedFrom", label: string, hint: string) =>
      m("label.field", [
        m("span.fieldlabel", label),
        m("textarea", {
          rows: 3, value: fields[key], disabled: this.busy, spellcheck: false,
          oninput: (e: Event) => {
            fields[key] = (e.target as HTMLTextAreaElement).value;
            this.saved = false;
          },
        }),
        m("span.fieldhint", hint),
      ]);
    const numeric = { inputmode: "numeric" };

    return [
      m("h2", "Mail in"),
      m("p.muted", "The SMTP server receiving mail for Notes, directly from the internet or relayed by your own mail server. "
        + "Saved to config.json, it applies at once: settings it can't listen with are refused."),
      this.status(mail),
      m("form.stackedform.configform", { onsubmit: (e: Event) => this.save(e) }, [
        m("h3", "Server"),
        text("hostname", "Host name", "The name this server gives itself, e.g. mail.example.com: the target of your MX record."),
        text("smtpBindAddress", "Address", "The interface to listen on, e.g. 127.0.0.1 behind a relay on this machine. 0.0.0.0: all interfaces."),
        text("smtpPort", "Port", "25 to receive from the internet. Another port when a relay or a TCP proxy forwards to it.", numeric),
        m(".field", [
          m("label.checkfield", [
            m("input", {
              type: "checkbox", checked: fields.smtpProxyProtocol, disabled: this.busy,
              onchange: (e: Event) => {
                fields.smtpProxyProtocol = (e.target as HTMLInputElement).checked;
                this.saved = false;
              },
            }),
            m("span", "PROXY protocol"),
          ]),
          m("span.fieldhint", "Only behind a TCP proxy sending it (nginx stream proxy_protocol on, HAProxy send-proxy): every connection must start with it."),
        ]),
        m("h3", "Senders"),
        list("acceptedDomains", "Accepted domains", "Mail is only accepted for addresses at these domains, one per line. Empty: any domain."),
        list("allowedFrom", "Allowed senders", "IP addresses or ranges (10.0.0.0/8) allowed to connect, one per line, e.g. your relay. Empty: anyone."),
        m("h3", "Limits"),
        text("maxMessageSizeBytes", "Largest message (bytes)", "Larger messages are refused.", numeric),
        text("smtpTimeoutSeconds", "Timeout (seconds)", "An idle connection is closed after this.", numeric),
        text("maxConnections", "Simultaneous connections", "Any more are refused, to be tried again later.", numeric),
        m("h3", "STARTTLS"),
        m("p.muted", ["PEM files on the server. Relative paths are from ", m("code", mail.configFolder), ". Blank: no STARTTLS."]),
        text("certFile", "Certificate file", "The certificate, optionally followed by its chain, e.g. certbot's fullchain.pem."),
        text("chainFile", "Chain file", "Only if the chain isn't in the certificate file, e.g. certbot's chain.pem."),
        text("keyFile", "Key file", "The private key, unencrypted PKCS#8 (BEGIN PRIVATE KEY), e.g. certbot's privkey.pem."),
        warnings.length > 0 ? m("ul.warnings", { role: "alert" }, warnings.map((warning) => m("li", warning))) : null,
        m(".buttons", mail.active ? [
          m("button", { type: "submit", disabled: this.busy || !dirty }, "Save"),
          m("button.secondary", {
            type: "button", disabled: this.busy || !dirty,
            onclick: () => {
              this.fields = fieldsOf(mail);
            },
          }, "Undo changes"),
          m("button.secondary", { type: "button", disabled: this.busy, onclick: () => this.deactivate() }, "Deactivate"),
        ] : m("button", { type: "submit", disabled: this.busy }, "Activate")),
        this.saved ? m("p.successmessage", { role: "status" }, "Saved.") : null,
      ]),
    ];
  }

  private status(mail: AdminMailIn): m.Children {
    const listening = mail.port !== 0;
    const expiresIn = mail.certNotAfter === undefined ? undefined : mail.certNotAfter - Date.now();
    const expiry = expiresIn === undefined ? undefined
      : expiresIn <= 0 ? "The STARTTLS certificate has expired: senders checking it won't deliver."
        : expiresIn < EXPIRY_WARNING_DAYS * DAY_MS ? "The STARTTLS certificate expires in less than " + EXPIRY_WARNING_DAYS + " days."
          : undefined;
    return [
      m("dl.userfacts", { "aria-live": "polite" }, [
        m("dt", "Status"),
        m("dd", !mail.active ? "Off" : listening ? "Listening on " + mail.smtpBindAddress + ":" + mail.port : "Not listening"),
        listening ? [
          m("dt", "STARTTLS"),
          m("dd", mail.certSubject === undefined ? "Off"
            : [mail.certSubject, m("br"), m("span.muted", "Expires " + formatTime(mail.certNotAfter!))]),
        ] : null,
      ]),
      mail.active && mail.error ? m("p.errormessage", { role: "alert" }, mail.error) : null,
      expiry ? m("ul.warnings", { role: "alert" }, m("li", expiry)) : null,
    ];
  }

  private save(e: Event) {
    e.preventDefault();
    const fields = this.fields!;
    const whole = (value: string) => (/^\s*\d+\s*$/.test(value) ? Number(value) : NaN);
    const smtpPort = whole(fields.smtpPort);
    const smtpTimeoutSeconds = whole(fields.smtpTimeoutSeconds);
    const maxConnections = whole(fields.maxConnections);
    const maxMessageSizeBytes = whole(fields.maxMessageSizeBytes);
    if (isNaN(smtpPort)) return this.refuse("The port must be a number.");
    if (isNaN(maxMessageSizeBytes)) return this.refuse("The largest message must be a number of bytes.");
    if (isNaN(smtpTimeoutSeconds)) return this.refuse("The timeout must be a number of seconds.");
    if (isNaN(maxConnections)) return this.refuse("The simultaneous connections must be a number.");
    this.act(ApiEndpoints.AdminSaveMailIn.call({
      hostname: fields.hostname, smtpBindAddress: fields.smtpBindAddress, smtpPort, smtpProxyProtocol: fields.smtpProxyProtocol,
      smtpTimeoutSeconds, maxConnections, acceptedDomains: lines(fields.acceptedDomains), allowedFrom: lines(fields.allowedFrom),
      maxMessageSizeBytes, certFile: fields.certFile, chainFile: fields.chainFile, keyFile: fields.keyFile,
    }), "The settings couldn't be saved.", true);
  }

  private refuse(error: string) {
    this.saved = false;
    notify(error);
  }

  private async deactivate() {
    if (!await ask("Stop receiving mail? The settings stay in this form.", { action: "Deactivate" })) return;
    this.act(ApiEndpoints.AdminDeactivateMailIn.call({}), "Incoming mail couldn't be deactivated.", false);
  }

  private act(call: Promise<AdminResult>, failure: string, showSaved: boolean) {
    this.busy = true;
    this.saved = false;
    call
      .then((result) => {
        if (result.ok) {
          this.saved = showSaved;
          this.load();
        } else {
          notify(result.error ?? failure);
        }
      })
      .catch((err: Error) => notify(err.message))
      .finally(() => (this.busy = false));
  }
}
