import { Component } from '@angular/core';
import { LguSeal } from '../../shared/ui/lgu-seal';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-landing',
  imports: [RouterLink, LguSeal],
  templateUrl: './landing.page.html',
  styleUrl: './landing.page.scss',
})
export class LandingPage {
}
