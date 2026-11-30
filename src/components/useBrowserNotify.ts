"use client";

import { useCallback, useEffect, useState } from "react";
import { browserStore, readNotifyChoice, writeNotifyChoice } from "@/lib/jobsstore";

const BLOCKED =
  "Your browser is blocking notifications for this site. Allow them in the browser's site settings, then tick this again.";

/**
 * The opt-in for browser notifications when a job ends. Nothing is requested on
 * load or when a job starts: the permission prompt only ever follows the person
 * ticking the box. The choice is remembered, but only counts while the browser
 * still allows notifications.
 */
export function useBrowserNotify() {
  const [supported, setSupported] = useState(false);
  const [on, setOn] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const has = typeof Notification !== "undefined";
    setSupported(has);
    setOn(has && Notification.permission === "granted" && readNotifyChoice(browserStore()));
  }, []);

  const change = useCallback(async (next: boolean) => {
    setMessage(null);
    if (!next) {
      writeNotifyChoice(browserStore(), false);
      setOn(false);
      return;
    }
    if (typeof Notification === "undefined") return;
    let permission = Notification.permission;
    // Asked here, in answer to the click, and nowhere else.
    if (permission === "default") permission = await Notification.requestPermission();
    const granted = permission === "granted";
    writeNotifyChoice(browserStore(), granted);
    setOn(granted);
    if (!granted) setMessage(BLOCKED);
  }, []);

  return { supported, on, message, change };
}

/** Shows a browser notification for a job that ended, when the tab is in the background. Format and title only. */
export function showBrowserNotification(headline: string, subject: string, tag: string): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    const n = new Notification(headline, { body: subject, tag });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    /* some browsers only allow notifications from a service worker; the toast and tab title still say it */
  }
}
