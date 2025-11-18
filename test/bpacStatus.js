// bpacStatus.js - Minimal module for getting Brother printer status using b-PAC extension

// Helper to check for b-PAC extension
export function isExtensionInstalled() {
  return document.body.classList.contains("bpac-extension-installed");
}

// Minimal IPrinter class for status queries
export class IPrinter {
  constructor(n) {
    this.p_ = n;
  }
  GetErrorCode() {
    const r = "IPrinter::GetErrorCode",
      u = { method: r, p: this.p_ };
    return new Promise((resolve, reject) => {
      const handler = (f) => {
        document.removeEventListener(r, handler);
        if (f.detail.ret == !1 || f.detail.connect == !1) reject("Can't connect to b-PAC");
        else resolve(f.detail.errorCode);
      };
      document.addEventListener(r, handler);
      n.appendMessage(u);
    });
  }
  GetErrorString() {
    const r = "IPrinter::GetErrorString",
      u = { method: r, p: this.p_ };
    return new Promise((resolve, reject) => {
      const handler = (f) => {
        document.removeEventListener(r, handler);
        if (f.detail.ret == !1 || f.detail.connect == !1) reject("Can't connect to b-PAC");
        else resolve(f.detail.errorString);
      };
      document.addEventListener(r, handler);
      n.appendMessage(u);
    });
  }
  IsPrinterOnline(name) {
    const r = "IPrinter::IsPrinterOnline",
      u = { method: r, p: this.p_, name };
    return new Promise((resolve, reject) => {
      const handler = (f) => {
        document.removeEventListener(r, handler);
        if (f.detail.connect == !1) reject("Can't connect to b-PAC");
        else resolve(f.detail.ret);
      };
      document.addEventListener(r, handler);
      n.appendMessage(u);
    });
  }
  GetInstalledPrinters() {
    const r = "IPrinter::GetInstalledPrinters",
      u = { method: r, p: this.p_ };
    return new Promise((resolve, reject) => {
      const handler = (f) => {
        document.removeEventListener(r, handler);
        if (f.detail.ret == !1 || f.detail.connect == !1) reject("Can't connect to b-PAC");
        else resolve(f.detail.printers);
      };
      document.addEventListener(r, handler);
      n.appendMessage(u);
    });
  }
}

// Minimal n.appendMessage implementation
export const n = {
  appendMessage: (msg) => {
    const evt = new CustomEvent("bpac_send", { detail: msg });
    document.dispatchEvent(evt);
  }
};

