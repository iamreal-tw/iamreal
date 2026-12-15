// The signed-in designer's navigation (design/copy/studio.md).
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "iamreal-ui/sidebar.tsx";
import { fromReact, raw } from "../../worker/src/pages/react.ts";
import type { Account } from "./account.ts";
import { HOME_LINK } from "./pages.ts";

const paths = {
  menu: "M3 5h18M3 12h18M3 19h18",
  close: "M5 5l14 14M19 5 5 19",
  works: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  order: "M7 20V4m-4 4 4-4 4 4m6-4v16m-4-4 4 4 4-4",
  book: "M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14",
  external: "M14 3h7v7M21 3 11 13M10 5H4v15h15v-6",
  settings: "M3 7h4m6 0h8M3 17h9m6 0h3M7 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0m5 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  logout: "M10 3H4v18h6M10 12h11m-5-5 5 5-5 5",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}

const itemStyle = "h-auto min-h-(--min-target) px-3 py-1 text-[length:inherit] text-foreground no-underline hover:bg-background hover:text-foreground hover:underline data-[active=true]:bg-background data-[active=true]:font-bold data-[active=true]:text-primary data-[active=true]:shadow-[inset_3px_0_var(--color-primary)]";

function NavItem({ href, icon, current = false, children }: { href: string; icon: keyof typeof paths; current?: boolean; children: string }) {
  return <SidebarMenuItem>
    <SidebarMenuButton asChild isActive={current} className={itemStyle}>
      <a href={href} aria-current={current ? "page" : undefined}><Icon name={icon} />{children}</a>
    </SidebarMenuButton>
  </SidebarMenuItem>;
}

export function deskNavigation(host: string, account: Account, current: "/" | "/account" | "/order" | "/guidelines",
  { publicPage, ordering = false }: { publicPage?: string; ordering?: boolean } = {}) {
  return fromReact(<>
    <button className="drawer-toggle" type="button" popoverTarget="desk-nav" popoverTargetAction="show" aria-label="開啟導覽"><Icon name="menu" /></button>
    <aside className="desk-side" id="desk-nav" popover="">
      <button className="drawer-toggle" type="button" popoverTarget="desk-nav" popoverTargetAction="hide" autoFocus aria-label="關閉導覽"><Icon name="close" /></button>
      <header>{raw(HOME_LINK)}<span className="host">{host}</span></header>
      <nav>
        <SidebarMenu className="m-0 list-none p-0">
          <NavItem icon="works" href="/" current={current === "/"}>作品管理</NavItem>
          {ordering || current === "/order" ? <NavItem icon="order" href="/order" current={current === "/order"}>排列公開作品</NavItem> : null}
          <NavItem icon="book" href="/guidelines" current={current === "/guidelines"}>卡面設計規範</NavItem>
          {publicPage ? <NavItem icon="external" href={publicPage}>查看公開的設計師頁面</NavItem> : null}
        </SidebarMenu>
      </nav>
      <footer>
        <p>@{account.threads}</p>
        <SidebarMenu className="m-0 list-none p-0">
          <NavItem icon="settings" href="/account" current={current === "/account"}>帳號設定</NavItem>
          <SidebarMenuItem>
            <form method="post" action="/logout">
              <SidebarMenuButton type="submit" className={itemStyle}><Icon name="logout" />登出</SidebarMenuButton>
            </form>
          </SidebarMenuItem>
        </SidebarMenu>
      </footer>
    </aside>
  </>);
}
