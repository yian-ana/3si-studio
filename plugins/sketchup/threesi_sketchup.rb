# encoding: UTF-8
require 'sketchup.rb'
require 'extensions.rb'

module ThreeSI
  unless file_loaded?(__FILE__)
    extension = SketchupExtension.new('3SI 联动', 'threesi_sketchup/main')
    extension.description = '将 SketchUp 当前场景手动发送到 3SI。'
    extension.version = '0.5.8'
    extension.creator = '3SI'
    Sketchup.register_extension(extension, true)
    file_loaded(__FILE__)
  end
end
