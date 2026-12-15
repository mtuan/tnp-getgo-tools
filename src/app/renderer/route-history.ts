/**
 * Whether a route change is a redirect (a page normalising its own address, such as adding or renaming a tab,
 * or sending an old route to its new one) rather than the user going somewhere: nothing was clicked or typed
 * since the last route change. A redirect replaces the current history entry. Pushing it would make Back
 * return to the old address, which redirects again, so Back would appear to do nothing.
 */
export function isRouteRedirect(currentRoute: string, nextRoute: string, userInputSinceRouteChange: boolean) {
  return !userInputSinceRouteChange && currentRoute !== nextRoute;
}
