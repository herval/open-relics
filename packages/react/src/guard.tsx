import { Component, type ReactNode } from "react";

type GuardProps = { children: ReactNode; instead: ReactNode; of: unknown };
/** An error in what's inside stays there: `instead` takes its place, and the app goes on. Another `of` tries again. */
export class Guard extends Component<GuardProps, { failed?: { of: unknown } }> {
  state: { failed?: { of: unknown } } = {};
  static getDerivedStateFromError() {
    return { failed: { of: undefined } };
  }
  static getDerivedStateFromProps({ of }: GuardProps, { failed }: { failed?: { of: unknown } }) {
    if (!failed) return null;
    return failed.of === undefined ? { failed: { of } } : failed.of === of ? null : { failed: undefined };
  }
  render() {
    return this.state.failed ? this.props.instead : this.props.children;
  }
}
