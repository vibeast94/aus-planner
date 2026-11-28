' Starts the AUS planner server with no visible window.
' Put a shortcut to this file in shell:startup to run it at every login.

Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "C:\Users\Taha\Desktop\Hermes\ScheduleBuilder"
sh.Run "cmd /c python serve.py > serve.log 2>&1", 0, False
