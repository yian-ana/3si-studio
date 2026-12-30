# encoding: UTF-8
require 'sketchup.rb'
require 'json'
require 'fileutils'
require 'securerandom'
require 'base64'
require 'net/http'
require 'uri'
require 'tmpdir'

module ThreeSI
  module Connector
    extend self

    EXECUTABLE_NAMES = ['3SI.exe'].freeze

    def desktop_executable?(file)
      File.file?(file) && EXECUTABLE_NAMES.any? { |name| File.basename(file).casecmp?(name) }
    end

    def discovered_executable
      bridge_dir = File.join(ENV.fetch('LOCALAPPDATA'), '3SI-Bridge')
      %w[dcc-bridge.json app-path.json].each do |name|
        file = File.join(bridge_dir, name)
        next unless File.file?(file)
        data = JSON.parse(File.read(file, encoding: 'UTF-8')) rescue nil
        exe = data.is_a?(Hash) ? data['executable'].to_s.strip : ''
        return exe if desktop_executable?(exe)
      end
      nil
    rescue StandardError
      nil
    end

    def desktop_executable
      discovered = discovered_executable
      return discovered if discovered

      saved = Sketchup.read_default('ThreeSIConnector', 'executable', '')
      return saved if desktop_executable?(saved)

      roots = [File.join(ENV.fetch('LOCALAPPDATA'), 'Programs'), ENV['ProgramFiles']].compact
      candidates = roots.flat_map do |root|
        ['3SI'].flat_map do |folder|
          EXECUTABLE_NAMES.map { |name| File.join(root, folder, name) }
        end
      end
      candidate = candidates.find { |file| desktop_executable?(file) }
      return candidate if candidate

      selected = UI.openpanel('请选择已安装的 3SI 程序', roots.first, '3SI 程序|3SI.exe||')
      return nil unless selected
      unless desktop_executable?(selected)
        raise '请选择安装目录中的 3SI.exe。'
      end
      Sketchup.write_default('ThreeSIConnector', 'executable', selected)
      selected
    end

    def send_current_scene
      return if @sending
      @sending = true
      handed_off = false
      files = []
      begin
        model = Sketchup.active_model
        raise '请先将当前 SketchUp 模型保存为 .skp，再连接 3SI。' if model.path.empty?
        executable = desktop_executable
        return unless executable

        inbox = File.join(ENV.fetch('LOCALAPPDATA'), '3SI-Bridge', 'SketchUpBridge')
        FileUtils.mkdir_p(inbox)
        ticket = SecureRandom.uuid
        glb = File.join(inbox, ticket + '.glb')
        manifest = File.join(inbox, ticket + '.json')
        files = [glb, manifest, manifest + '.pending']
        source = File.realpath(model.path)

        Sketchup.set_status_text('正在发送当前场景到 3SI…')
        export_scene(model, glb)
        write_result(manifest, scene_info(source))
        pid = Process.spawn([executable, executable], "--threesi-sketchup=#{ticket}", chdir: File.dirname(executable))
        Process.detach(pid)
        handed_off = true
        Sketchup.set_status_text('已发送，请在 3SI 查看接收结果。')
      rescue StandardError => error
        UI.messagebox("发送到 3SI 失败。\n#{error.message}")
      ensure
        files.each { |file| FileUtils.rm_f(file) } unless handed_off
        @sending = false
      end
    end

    def export_scene(model, output)
      raise 'SketchUp 未能导出当前场景。请确认模型已保存，并使用支持 GLB 导出的 SketchUp 2025。' unless model.export(output, false) && File.file?(output)
    end

    def scene_info(source)
      { version: 1, source: source, name: File.basename(source, File.extname(source)) }
    end

    def write_result(filename, data)
      pending = filename + '.pending'
      File.write(pending, JSON.generate(data), encoding: 'UTF-8')
      File.rename(pending, filename)
    ensure
      FileUtils.rm_f(pending)
    end

    def job_active?(request, expires_at)
      File.file?(request) && (Time.now.to_f * 1000) < expires_at
    end

    def same_source?(model, source)
      !model.path.empty? && File.realpath(model.path).tr('\\', '/').casecmp?(source.tr('\\', '/'))
    rescue SystemCallError
      false
    end

    def run_requested_export(model, source, folder, request, expires_at)
      glb = File.join(folder, 'scene.glb')
      marker = File.join(folder, 'exporting')
      begin
        return unless job_active?(request, expires_at)
        File.write(marker, '')
        export_scene(model, glb)
        write_result(File.join(folder, 'result.json'), scene_info(source)) if job_active?(request, expires_at)
      rescue StandardError
        write_result(File.join(folder, 'error.json'), { code: 'export' }) if job_active?(request, expires_at)
      ensure
        unless job_active?(request, expires_at)
          FileUtils.rm_f([glb, marker])
          Dir.rmdir(folder) rescue nil
        end
        active = Sketchup.active_model
        Sketchup.quit if active == model && same_source?(active, source) && !active.modified?
      end
    end

    def receive_path_request
      folder = ENV.delete('THREE_SI_SKETCHUP_IMPORT_JOB')
      return unless folder && File.basename(folder).match?(/\Apath-[A-Za-z0-9]{6}\z/)
      request = File.join(folder, 'request.json')
      return unless File.file?(request) && File.size(request) <= 16384
      job = JSON.parse(File.read(request, encoding: 'UTF-8'))
      source = job['source']
      expires_at = job['expiresAt']
      return unless job['version'] == 1 && source.is_a?(String) && expires_at.is_a?(Numeric) && job_active?(request, expires_at)
      unless Sketchup.version.to_i == 25
        write_result(File.join(folder, 'error.json'), { code: 'version' })
        return
      end

      # A startup model can already be open before Ruby observers are registered.
      ready_by = Process.clock_gettime(Process::CLOCK_MONOTONIC) + 20
      timer = UI.start_timer(0.25, true) do
        model = Sketchup.active_model
        if !job_active?(request, expires_at)
          UI.stop_timer(timer)
          Sketchup.quit if same_source?(model, source) && !model.modified?
        elsif same_source?(model, source)
          UI.stop_timer(timer)
          run_requested_export(model, source, folder, request, expires_at)
        elsif Process.clock_gettime(Process::CLOCK_MONOTONIC) >= ready_by
          UI.stop_timer(timer)
          write_result(File.join(folder, 'error.json'), { code: 'model' })
        end
      end
    rescue StandardError => error
      warn("3SI 无法读取导入任务：#{error.class}")
    end

    def bridge_info
      bridge_file = File.join(ENV.fetch('LOCALAPPDATA'), '3SI-Bridge', 'dcc-bridge.json')
      return nil unless File.file?(bridge_file)
      data = JSON.parse(File.read(bridge_file, encoding: 'UTF-8'))
      port = data['port'].to_i
      token = data['token'].to_s.strip
      return nil if port <= 0 || token.empty?
      { port: port, token: token }
    rescue StandardError
      nil
    end

    def bridge_http(method, path, payload = nil, timeout = 4.0)
      info = bridge_info
      raise '未检测到运行中的 3SI 桌面端，请先打开 3SI Studio。' unless info

      http = Net::HTTP.new('127.0.0.1', info[:port])
      http.open_timeout = timeout
      http.read_timeout = timeout
      req = method == :post ? Net::HTTP::Post.new(path) : Net::HTTP::Get.new(path)
      req['X-3SI-Bridge-Token'] = info[:token]
      if payload
        req['Content-Type'] = 'application/json; charset=utf-8'
        req.body = JSON.generate(payload)
      end
      res = http.request(req)
      raise "3SI 桥接返回状态 #{res.code}" unless res.code.to_i.between?(200, 299)
      body = res.body.to_s.strip
      body.empty? ? {} : JSON.parse(body)
    end

    def live_camera_info(view)
      cam = view.camera
      eye = cam.eye
      target = cam.target
      inch_to_m = 0.0254
      pos = [(eye.x.to_f * inch_to_m).round(4), (eye.y.to_f * inch_to_m).round(4), (eye.z.to_f * inch_to_m).round(4)]
      tgt = [(target.x.to_f * inch_to_m).round(4), (target.y.to_f * inch_to_m).round(4), (target.z.to_f * inch_to_m).round(4)]
      fov = cam.perspective? ? cam.fov.to_f.round(2) : 35.0
      w = [view.vpwidth.to_i, 320].max
      h = [view.vpheight.to_i, 240].max
      { name: 'SketchUp Viewport', fov: fov, position: pos, target: tgt, width: w, height: h }
    rescue StandardError
      { width: view.vpwidth.to_i, height: view.vpheight.to_i }
    end

    def bridge_http_async(method, path, payload = nil, &callback)
      info = bridge_info
      unless info
        callback.call(false, '未检测到运行中的 3SI 桌面端，请先打开 3SI Studio。', nil) if callback
        return false
      end

      if defined?(Sketchup::Http::Request)
        url = "http://127.0.0.1:#{info[:port]}#{path}"
        http_method = method == :post ? Sketchup::Http::POST : Sketchup::Http::GET
        req = Sketchup::Http::Request.new(url, http_method)
        headers = { 'X-3SI-Bridge-Token' => info[:token] }
        if payload
          headers['Content-Type'] = 'application/json; charset=utf-8'
          req.body = JSON.generate(payload)
        end
        req.headers = headers
        @inflight_requests ||= {}
        req_key = req.object_id
        @inflight_requests[req_key] = req
        req.start do |_request, response|
          @inflight_requests.delete(req_key) if @inflight_requests
          code = response ? response.status_code.to_i : 0
          if code.between?(200, 299)
            body = response.body.to_s.strip
            parsed = body.empty? ? {} : (JSON.parse(body) rescue {})
            callback.call(true, nil, parsed) if callback
          else
            callback.call(false, "3SI 桥接返回状态 #{code}", nil) if callback
          end
        end
        true
      else
        begin
          parsed = bridge_http(method, path, payload, 4.0)
          callback.call(true, nil, parsed) if callback
          true
        rescue StandardError => error
          callback.call(false, error.message, nil) if callback
          false
        end
      end
    end

    def send_viewport
      now_mono = Process.clock_gettime(Process::CLOCK_MONOTONIC)
      if @live_syncing && @live_sync_started_at && (now_mono - @live_sync_started_at) > 10.0
        @live_syncing = false
      end
      return false if @live_syncing
      @live_syncing = true
      @live_sync_started_at = now_mono
      tmp_jpg = nil
      async_dispatched = false
      begin
        raise '请先打开 3SI Studio。' unless bridge_info
        model = Sketchup.active_model
        view = model&.active_view
        raise '未找到可用的 SketchUp 视口。' unless view

        w = [view.vpwidth.to_i, 320].max
        h = [view.vpheight.to_i, 240].max
        max_edge = 1920
        long_edge = [w, h].max
        if long_edge > max_edge
          scale = max_edge.to_f / long_edge.to_f
          w = [(w * scale).round, 320].max
          h = [(h * scale).round, 240].max
        end

        tmp_jpg = File.join(Dir.tmpdir, "threesi_su_#{SecureRandom.hex(6)}.jpg")
        ok = view.write_image(
          filename: tmp_jpg,
          width: w,
          height: h,
          antialias: true,
          compression: 0.92
        )
        raise 'SketchUp 视口抓图失败。' unless ok && File.file?(tmp_jpg) && File.size(tmp_jpg) > 64

        b64 = Base64.strict_encode64(File.binread(tmp_jpg))
        FileUtils.rm_f(tmp_jpg)
        tmp_jpg = nil

        camera_hash = live_camera_info(view)
        camera_hash[:width] = w
        camera_hash[:height] = h
        scene_name = model.path.empty? ? (model.title.to_s.strip.empty? ? 'SketchUpScene' : model.title) : File.basename(model.path, File.extname(model.path))

        payload = {
          provider: 'sketchup',
          sceneName: scene_name,
          sourcePath: model.path.to_s,
          version: "SketchUp #{Sketchup.version}",
          capabilities: ['manual-viewport', 'camera'],
          camera: camera_hash,
          image: "data:image/jpeg;base64,#{b64}"
        }

        async_dispatched = bridge_http_async(:post, '/v1/dcc/viewport', payload) do |ok_req, err_msg, _res|
          @live_syncing = false
          if ok_req
            Sketchup.set_status_text("3SI 视口已同步 (#{Time.now.strftime('%H:%M:%S')})")
          else
            UI.messagebox("同步到 3SI 失败。\n#{err_msg}")
          end
        end
      rescue StandardError => error
        UI.messagebox("同步到 3SI 失败。\n#{error.message}")
        false
      ensure
        FileUtils.rm_f(tmp_jpg) if tmp_jpg
        @live_syncing = false unless async_dispatched
      end
    end

    # 新会话不会执行上次关闭连接后才返回的指令。
    def toggle_modeling
      if @remote_poll_timer
        UI.stop_timer(@remote_poll_timer)
        @remote_poll_timer = @modeling_session = nil
        Sketchup.set_status_text('已关闭 3SI AI 建模连接')
        return
      end
      unless defined?(Sketchup::Http::Request)
        UI.messagebox('此版本不支持异步连接，请升级 SketchUp 后使用 AI 建模。')
        return
      end
      session = @modeling_session = SecureRandom.uuid
      busy = false
      @remote_poll_timer = UI.start_timer(1.2, true) do
        next if @modeling_session != session || busy || @live_syncing || !bridge_info
        busy = true
        begin
          bridge_http_async(:get, "/v1/dcc/commands/next?provider=sketchup&session=#{session}") do |ok, _err, res|
            busy = false
            next unless ok && @modeling_session == session
            cmd = res.is_a?(Hash) ? res['command'] : nil
            handle_remote_command(cmd) if cmd.is_a?(Hash) && cmd['id']
          end
        rescue StandardError
          busy = false
        end
      end
      Sketchup.set_status_text('已开启 3SI AI 建模连接，再次点击可关闭')
    end

    def collect_scene_info
      model = Sketchup.active_model
      raise '未找到打开的 SketchUp 模型。' unless model
      inch_to_mm = 25.4
      entities = model.active_entities
      items = []
      entities.each do |ent|
        break if items.length >= 100
        next unless ent.is_a?(Sketchup::Group) || ent.is_a?(Sketchup::ComponentInstance) || ent.is_a?(Sketchup::Face)
        bb = ent.bounds
        min_p = bb.min
        max_p = bb.max
        name = if ent.respond_to?(:name) && !ent.name.to_s.strip.empty?
                 ent.name.to_s.strip
               elsif ent.is_a?(Sketchup::ComponentInstance) && ent.definition
                 ent.definition.name.to_s.strip
               else
                 ent.typename
               end
        items << {
          id: ent.entityID,
          type: ent.typename,
          name: name,
          layer: ent.layer ? ent.layer.name : '',
          material: ent.material ? ent.material.display_name : '',
          sizeMm: [
            ((max_p.x - min_p.x).to_f * inch_to_mm).round(1),
            ((max_p.y - min_p.y).to_f * inch_to_mm).round(1),
            ((max_p.z - min_p.z).to_f * inch_to_mm).round(1)
          ],
          minMm: [
            (min_p.x.to_f * inch_to_mm).round(1),
            (min_p.y.to_f * inch_to_mm).round(1),
            (min_p.z.to_f * inch_to_mm).round(1)
          ]
        }
      end
      mats = model.materials.map(&:display_name).first(60)
      layers = model.layers.map(&:name).first(60)
      cam_hash = live_camera_info(model.active_view)
      {
        sceneName: model.path.empty? ? (model.title.to_s.strip.empty? ? 'SketchUpScene' : model.title) : File.basename(model.path, File.extname(model.path)),
        sourcePath: model.path.to_s,
        version: "SketchUp #{Sketchup.version}",
        unitHint: 'SketchUp Ruby 内部长度支持 .mm / .m（例如 3000.mm），返回尺寸均为毫米(mm)',
        entityCount: entities.length,
        selectionCount: model.selection.length,
        objects: items,
        materials: mats,
        layers: layers,
        camera: cam_hash
      }
    end

    def run_modeling_script(params)
      model = Sketchup.active_model
      raise '未找到打开的 SketchUp 模型。' unless model
      script = params['script'].to_s
      if script.strip.empty? && params['scriptB64']
        script = Base64.decode64(params['scriptB64'].to_s).force_encoding('UTF-8')
      end
      raise '建模脚本不能为空。' if script.strip.empty?
      raise '脚本包含被禁止的系统命令。' if script.match?(/\b(system|exec|spawn|popen|fork|FileUtils\.rm|File\.delete|File\.unlink|Dir\.rmdir|`)/i)

      op_name = params['description'].to_s.strip
      op_name = '3SI Agent 建模' if op_name.empty?
      op_name = op_name[0, 60]

      result_val = nil
      model.start_operation(op_name, true)
      begin
        sandbox = Object.new
        sandbox.instance_variable_set(:@model, model)
        sandbox.instance_variable_set(:@entities, model.active_entities)
        sandbox.instance_variable_set(:@selection, model.selection)
        sandbox.instance_variable_set(:@materials, model.materials)
        sandbox.instance_variable_set(:@view, model.active_view)
        result_val = sandbox.instance_eval("model = @model; entities = @entities; selection = @selection; materials = @materials; view = @view;\n#{script}")
        model.commit_operation
        model.active_view&.invalidate
      rescue StandardError => e
        model.abort_operation
        raise e
      end
      {
        output: result_val.nil? ? 'ok' : result_val.to_s[0, 2000],
        entityCount: model.active_entities.length
      }
    end

    def handle_remote_command(cmd)
      result_path = "/v1/dcc/commands/#{cmd['id']}/result"
      action = cmd['action'].to_s
      params = cmd['params'].is_a?(Hash) ? cmd['params'] : {}
      begin
        data = case action
               when 'get_scene_info' then collect_scene_info
               when 'run_script' then run_modeling_script(params)
               else raise "暂不支持的指令：#{action}"
               end
        result = { id: cmd['id'], ok: true, data: data }
      rescue StandardError => e
        result = { id: cmd['id'], ok: false, error: e.message.to_s[0, 1000] }
      end
      bridge_http_async(:post, result_path, result)
    end

    unless file_loaded?(__FILE__)
      command = UI::Command.new('导出模型到 3SI') { send_current_scene }
      command.tooltip = '导出模型到 3SI（3D 视口）'
      command.status_bar_text = '发送当前模型和贴图到 3SI 3D 视口。再次发送会更新同一个渲染项目。'
      command.small_icon = File.join(__dir__, 'toolbar.png')
      command.large_icon = command.small_icon

      live_sync_cmd = UI::Command.new('同步当前视口到 3SI') { send_viewport }
      live_sync_cmd.tooltip = '只同步一次当前视口到 3SI'
      live_sync_cmd.status_bar_text = '免导出，直接将当前 SketchUp 视口画面同步到 3SI Studio 进行 AI 渲染。'
      live_sync_cmd.small_icon = command.small_icon
      live_sync_cmd.large_icon = command.large_icon

      modeling_cmd = UI::Command.new('AI 建模连接') { toggle_modeling }
      modeling_cmd.tooltip = '开启或关闭 3SI AI 建模连接'
      modeling_cmd.status_bar_text = '允许 3SI 读取场景信息和执行建模脚本，仅本次会话有效。'
      modeling_cmd.set_validation_proc { @remote_poll_timer ? MF_CHECKED : MF_ENABLED }

      submenu = UI.menu('Extensions').add_submenu('3SI Studio')
      submenu.add_item(live_sync_cmd)
      submenu.add_item(command)
      submenu.add_separator
      submenu.add_item(modeling_cmd)

      toolbar = UI::Toolbar.new('3SI')
      toolbar.add_item(live_sync_cmd)
      toolbar.add_item(command)
      toolbar.get_last_state == TB_NEVER_SHOWN ? toolbar.show : toolbar.restore
      receive_path_request
      file_loaded(__FILE__)
    end
  end
end
