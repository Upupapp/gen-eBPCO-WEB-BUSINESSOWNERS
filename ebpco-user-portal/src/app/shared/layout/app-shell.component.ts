import { Component, HostListener, inject, signal } from '@angular/core';
import { LguSeal } from '../../shared/ui/lgu-seal';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../../core/session/auth.service';
import { NotificationStore } from '../../core/stores/notification.store';
import { ToastHostComponent } from '../ui/toast-host.component';
import { fullName } from '../../core/domain/user.model';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ToastHostComponent, LguSeal],
  templateUrl: './app-shell.component.html',
  styleUrl: './app-shell.component.scss',
})
export class AppShellComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly notifications = inject(NotificationStore);

  /** Off-canvas drawer state. Only meaningful below 1024px; above it the CSS
   *  ignores this entirely and the sidebar is always visible. */
  protected readonly navOpen = signal(false);

  /** Desktop icon-only rail state. Only meaningful at/above 1024px — the CSS
   *  scopes every collapsed-mode rule to that breakpoint so a stale collapsed
   *  class can't fight the off-canvas drawer's own width/transform below it.
   *  Deliberately NOT reset on navigation (unlike navOpen): it's a standing
   *  layout preference, not a transient overlay. */
  protected readonly sidebarCollapsed = signal(false);

  constructor() {
    // Close on navigation, or the drawer stays over the page the citizen just
    // asked for.
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => this.navOpen.set(false));
  }

  protected toggleNav(): void { this.navOpen.update((v) => !v); }
  protected closeNav(): void { this.navOpen.set(false); }
  protected toggleSidebarCollapse(): void { this.sidebarCollapsed.update((v) => !v); }

  /** Puts the main column back where it belongs: see the comment on `.ds-main` in the template. */
  protected unscroll(event: Event): void {
    const main = event.target as HTMLElement;
    if (main.scrollTop !== 0 || main.scrollLeft !== 0) main.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void { this.closeNav(); }

  userName(): string {
    const u = this.auth.currentUser();
    return u ? fullName(u) : '';
  }

  userPhoto(): string | null {
    return this.auth.photoUrl();
  }

  async logout(): Promise<void> {
    await this.auth.logout();
    this.router.navigate(['/login']);
  }
}
