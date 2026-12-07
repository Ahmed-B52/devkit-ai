import { Outlet, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { AppFrame } from "./components/ui";
import { ChainPage, ContractPage, DeskPage, DomainPage, GeneratePage, LintPage, MockPage } from "./pages/app";
import {
  DocsChain,
  DocsContracts,
  DocsDomain,
  DocsGeneration,
  DocsLayout,
  DocsMocking,
  DocsOverview,
  DocsQuickstart,
  DocsReading,
  DocsSecurity,
} from "./pages/docs";
import { HomePage } from "./pages/home";

function Root() {
  return (
    <>
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-brass focus:px-3 focus:py-2 focus:text-ink">
        Skip to content
      </a>
      <Outlet />
    </>
  );
}

function NotFound() {
  return (
    <main id="content" className="mx-auto max-w-xl px-6 py-24">
      <h1 className="font-serif text-4xl">That page is not in the book.</h1>
      <p className="mt-4 text-paper-dim">The desk and the docs are linked from the home page.</p>
    </main>
  );
}

function AppLayout() {
  return (
    <AppFrame>
      <Outlet />
    </AppFrame>
  );
}

const rootRoute = createRootRoute({ component: Root, notFoundComponent: NotFound });
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: HomePage });
const docsRoute = createRoute({ getParentRoute: () => rootRoute, path: "docs", component: DocsLayout });
const docsIndexRoute = createRoute({ getParentRoute: () => docsRoute, path: "/", component: DocsOverview });
const quickstartRoute = createRoute({ getParentRoute: () => docsRoute, path: "quickstart", component: DocsQuickstart });
const contractsRoute = createRoute({ getParentRoute: () => docsRoute, path: "contracts", component: DocsContracts });
const generationRoute = createRoute({ getParentRoute: () => docsRoute, path: "generation", component: DocsGeneration });
const mockingRoute = createRoute({ getParentRoute: () => docsRoute, path: "mocking", component: DocsMocking });
const readingRoute = createRoute({ getParentRoute: () => docsRoute, path: "reading", component: DocsReading });
const domainRoute = createRoute({ getParentRoute: () => docsRoute, path: "domain", component: DocsDomain });
const chainDocsRoute = createRoute({ getParentRoute: () => docsRoute, path: "chain", component: DocsChain });
const securityDocsRoute = createRoute({ getParentRoute: () => docsRoute, path: "security", component: DocsSecurity });
const appRoute = createRoute({ getParentRoute: () => rootRoute, path: "app", component: AppLayout });
const deskRoute = createRoute({ getParentRoute: () => appRoute, path: "/", component: DeskPage });
const contractRoute = createRoute({ getParentRoute: () => appRoute, path: "contract", component: ContractPage });
const generateRoute = createRoute({ getParentRoute: () => appRoute, path: "generate", component: GeneratePage });
const mockRoute = createRoute({ getParentRoute: () => appRoute, path: "mock", component: MockPage });
const lintRoute = createRoute({ getParentRoute: () => appRoute, path: "lint", component: LintPage });
const domainAppRoute = createRoute({ getParentRoute: () => appRoute, path: "domain", component: DomainPage });
const chainAppRoute = createRoute({ getParentRoute: () => appRoute, path: "chain", component: ChainPage });

const routeTree = rootRoute.addChildren([
  indexRoute,
  docsRoute.addChildren([
    docsIndexRoute,
    quickstartRoute,
    contractsRoute,
    generationRoute,
    mockingRoute,
    readingRoute,
    domainRoute,
    chainDocsRoute,
    securityDocsRoute,
  ]),
  appRoute.addChildren([deskRoute, contractRoute, generateRoute, mockRoute, lintRoute, domainAppRoute, chainAppRoute]),
]);

export const router = createRouter({ routeTree, defaultNotFoundComponent: NotFound });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
