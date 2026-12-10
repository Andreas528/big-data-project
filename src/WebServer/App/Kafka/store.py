latest = None

def store(value):
    global latest
    latest = value

def get():
    return latest