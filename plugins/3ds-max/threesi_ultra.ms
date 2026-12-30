-- 3SI Studio: register a local on/off button for this Max process.
-- No network service, timer or Max Ultra client is started here.
(
    local adapter = (getFilenamePath (getSourceFileName())) + "threesi_ultra.py"
    local vendor = (getDir #temp) + "\\c6977570-25a6-41b0-b9bb-b3be8101123c\\.installation-complete.json"
    if (maxVersion())[1] >= 24000 and doesFileExist vendor and doesFileExist adapter do (
        try (
            -- Run in a private module namespace, independent of other startup scripts.
            local file = substituteString (substituteString adapter "\\" "/") "'" "\\'"
            python.Execute ("__import__('runpy').run_path('" + file + "')")
        ) catch (format "3SI Max Ultra: %\n" (getCurrentException()))
    )
)
