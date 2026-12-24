"use client";

import { Component, type ReactNode } from "react";

/**
 * Keeps a broken menu preview from taking the home page with it. The server
 * already falls back when the API cannot be reached; this catches what happens
 * after that — a card that fails to render in the browser, say.
 */
export class MenuErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
