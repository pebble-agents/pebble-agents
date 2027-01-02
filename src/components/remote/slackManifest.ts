/**
 * What a user pastes into Slack to create the app: the permissions and events
 * `src-tauri/src/channels/slack.rs` relies on, with Socket Mode on.
 */
export const SLACK_MANIFEST = JSON.stringify(
  {
    display_information: { name: "Pebble Agents" },
    features: {
      app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false },
      bot_user: { display_name: "Pebble Agents", always_online: false },
    },
    oauth_config: {
      scopes: {
        bot: [
          "chat:write",
          "channels:history",
          "groups:history",
          "im:history",
          "users:read",
          "files:read",
          "files:write",
        ],
      },
    },
    settings: {
      event_subscriptions: { bot_events: ["message.channels", "message.groups", "message.im"] },
      interactivity: { is_enabled: true },
      org_deploy_enabled: false,
      socket_mode_enabled: true,
      token_rotation_enabled: false,
    },
  },
  null,
  2,
);
