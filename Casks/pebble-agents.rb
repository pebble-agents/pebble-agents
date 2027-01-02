cask "pebble-agents" do
  version "1.0.14"
  sha256 "c0a36fcb8866649e362236c61d7a6352f09a7106acc0548a55a52a083f507c47"

  url "https://github.com/pebble-agents/pebble-agents/releases/download/v#{version}/Pebble.Agents_#{version}_universal.dmg"
  name "Pebble Agents"
  desc "Local-first workspace for running teams of AI agents"
  homepage "https://github.com/pebble-agents/pebble-agents"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on :macos

  app "Pebble Agents.app"

  uninstall quit: "dev.forge.app"

  # Only `brew uninstall --zap` removes these: they hold the user's packs, chats and keys.
  zap trash: [
    "~/Library/Application Support/dev.forge.app",
    "~/Library/Caches/dev.forge.app",
    "~/Library/HTTPStorages/dev.forge.app",
    "~/Library/Preferences/dev.forge.app.plist",
    "~/Library/Saved Application State/dev.forge.app.savedState",
    "~/Library/WebKit/dev.forge.app",
  ]

  caveats <<~EOS
    Pebble Agents is not signed with an Apple Developer ID yet, so macOS blocks
    its first launch. The steps to open it are here:
      https://github.com/pebble-agents/pebble-agents#the-first-launch-warning
  EOS
end
