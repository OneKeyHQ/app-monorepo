# frozen_string_literal: true

require 'json'
require 'fileutils'

# Only an SDK client credential is suitable for distribution in an app bundle.
# Never supply a Marketing API token here.
output = File.join(ENV.fetch('TARGET_BUILD_DIR'), ENV.fetch('UNLOCALIZED_RESOURCES_FOLDER_PATH'), 'tiktok-attribution.json')
FileUtils.rm_f(output)
exit unless ENV['CONFIGURATION'] == 'Release' && ENV['PLATFORM_NAME'] == 'iphoneos' && ENV['ONEKEY_MAC_CATALYST'] != '1'

settings = {}
env_file = File.expand_path('../../../.env.expo', __dir__)
if File.file?(env_file)
  File.foreach(env_file) do |line|
    key, value = line.chomp.split('=', 2)
    settings[key] = value if %w[TIKTOK_IOS_APP_IDS TIKTOK_IOS_SDK_ACCESS_TOKEN].include?(key)
  end
end

ids = (ENV['TIKTOK_IOS_APP_IDS'] || settings['TIKTOK_IOS_APP_IDS']).to_s.split(',', -1).map(&:strip).uniq
token = ENV['TIKTOK_IOS_SDK_ACCESS_TOKEN'] || settings['TIKTOK_IOS_SDK_ACCESS_TOKEN']
if ids.empty? && token.to_s.empty?
  warn 'warning: TikTok iOS install attribution has no bundled configuration'
  exit
end

valid_ids = ids.all? { |id| id.match?(/\A[1-9][0-9]{0,18}\z/) && id.to_i <= 9_223_372_036_854_775_807 }
unless !ids.empty? && valid_ids && token.to_s.match?(/\A\S{1,1024}\z/)
  abort 'error: Invalid TikTok iOS SDK client configuration'
end

FileUtils.mkdir_p(File.dirname(output))
File.write(output, JSON.generate(appIds: ids, sdkAccessToken: token))
