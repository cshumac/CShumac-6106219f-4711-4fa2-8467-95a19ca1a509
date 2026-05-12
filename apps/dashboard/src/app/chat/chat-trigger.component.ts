import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ChatPanelStateService } from './chat-panel.state';

@Component({
  selector: 'app-chat-trigger',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-trigger.component.html',
})
export class ChatTriggerComponent {
  private readonly state = inject(ChatPanelStateService);
  protected readonly open = this.state.open;

  toggle(): void {
    this.state.toggle();
  }
}
